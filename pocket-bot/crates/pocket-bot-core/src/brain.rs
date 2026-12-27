use std::{collections::BTreeMap, path::Path};

use rusqlite::{Connection, OpenFlags, params, types::ValueRef};
use serde::Serialize;
use serde_json::{Map, Value};

#[cfg(any(feature = "network", test))]
#[path = "brain_refresh.rs"]
pub mod refresh;

const MAX_ROWS: u32 = 200;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AbiData {
    MepTemplates,
    StageGateScorecards,
    CategoryTracker,
    OpportunityMapping,
    CategoryTrackerBrands,
    CategoryTrackerEntities,
    OpportunityYoutubeCategories,
    OpportunityCountries,
}

impl AbiData {
    fn names(self) -> &'static [&'static str] {
        match self {
            Self::MepTemplates => &["mep_templates", "snap_mep_templates"],
            Self::StageGateScorecards => &["stage_gate_scorecards", "snap_stage_gate_scorecards"],
            Self::CategoryTracker => &[
                "abi_category_tracker",
                "category_tracker",
                "v_abi_category_tracker",
            ],
            Self::OpportunityMapping => &[
                "abi_opportunity_mapping",
                "opportunity_mapping",
                "v_abi_opportunity_mapping",
            ],
            Self::CategoryTrackerBrands => &["v_category_tracker_brands"],
            Self::CategoryTrackerEntities => &["v_category_tracker_entities"],
            Self::OpportunityYoutubeCategories => &["v_opportunity_youtube_categories"],
            Self::OpportunityCountries => &["v_opportunity_countries"],
        }
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub struct BrainDocument {
    pub id: i64,
    pub domain: String,
    pub source_table: String,
    pub country_code: Option<String>,
    pub ref_date: Option<String>,
    pub title: String,
    pub body: String,
    pub url: Option<String>,
    pub metadata_json: Option<String>,
}

pub struct BrainReader(Connection);

impl BrainReader {
    fn latest_gdp(query: &str, domain: Option<&str>) -> bool {
        domain == Some("world_bank")
            && query
                .split(|c: char| !c.is_alphanumeric())
                .any(|word| word.eq_ignore_ascii_case("gdp"))
    }
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let db = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_ONLY
                | OpenFlags::SQLITE_OPEN_URI
                | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )?;
        db.busy_timeout(std::time::Duration::ZERO)?;
        db.execute_batch("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;")?;
        Ok(Self(db))
    }

    pub fn metadata(&self) -> rusqlite::Result<BTreeMap<String, Option<String>>> {
        self.0
            .prepare("SELECT key, value FROM brain_meta")?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect()
    }

    pub fn search(
        &self,
        query: &str,
        domain: Option<&str>,
        country: Option<&str>,
        limit: u32,
    ) -> rusqlite::Result<Vec<BrainDocument>> {
        self.search_index(query, domain, country, limit, ("main", ""))
    }

    #[cfg(any(feature = "network", test))]
    pub fn search_with_refresh(
        &self,
        bundle_path: &Path,
        refresh_path: &Path,
        query: &str,
        domain: Option<&str>,
        country: Option<&str>,
        limit: u32,
    ) -> rusqlite::Result<Vec<BrainDocument>> {
        let combined = (|| {
            let refresh = refresh::open_cache(refresh_path)?;
            let mut bundle_uri =
                url::Url::from_file_path(bundle_path).map_err(|_| rusqlite::Error::InvalidQuery)?;
            bundle_uri.set_query(Some("mode=ro"));
            refresh
                .0
                .execute("ATTACH DATABASE ?1 AS bundle", [bundle_uri.as_str()])?;
            let mut docs =
                refresh.search_index(query, domain, country, limit, ("main", "bundle"))?;
            let latest_gdp = Self::latest_gdp(query, domain);
            let remaining = if latest_gdp {
                limit
            } else {
                limit.min(MAX_ROWS).saturating_sub(docs.len() as u32)
            };
            docs.extend(refresh.search_index(
                query,
                domain,
                country,
                remaining,
                ("bundle", "main"),
            )?);
            if latest_gdp {
                docs.sort_by(|a, b| b.ref_date.cmp(&a.ref_date));
                docs.truncate(limit.min(MAX_ROWS) as usize);
            }
            Ok::<_, rusqlite::Error>(docs)
        })();
        combined.or_else(|_| self.search(query, domain, country, limit))
    }

    fn search_index(
        &self,
        query: &str,
        domain: Option<&str>,
        country: Option<&str>,
        limit: u32,
        (schema, other): (&str, &str),
    ) -> rusqlite::Result<Vec<BrainDocument>> {
        let words = query
            .split(|c: char| !c.is_alphanumeric())
            .filter(|word| !word.is_empty())
            .take(32)
            .map(|word| format!("\"{word}\""))
            .collect::<Vec<_>>();
        if words.is_empty() || limit == 0 {
            return Ok(vec![]);
        }
        let terms = words.join(" ");
        let order = if Self::latest_gdp(query, domain) {
            "d.ref_date DESC, d.id"
        } else {
            "bm25(documents_fts, 4, 1), d.id"
        };
        let exclude = if other.is_empty() {
            String::new()
        } else {
            let comparison = if schema == "main" { ">" } else { ">=" };
            format!("AND NOT EXISTS (SELECT 1 FROM {other}.documents f
                WHERE (f.doc_key = d.doc_key OR (
                    f.source_table = d.source_table AND f.country_code IS d.country_code
                    AND json_extract(f.metadata_json, '$.video_id') = json_extract(d.metadata_json, '$.video_id')
                ))
                AND f.id IN (SELECT rowid FROM {other}.documents_fts WHERE documents_fts MATCH ?1)
                AND julianday(COALESCE(json_extract(f.metadata_json, '$.fetched_at'), f.ref_date)) {comparison}
                    COALESCE(julianday(COALESCE(json_extract(d.metadata_json, '$.fetched_at'), d.ref_date)), 0))")
        };
        self.0.prepare(&format!(
            "SELECT d.id, d.domain, d.source_table, d.country_code, d.ref_date, d.title, d.body, d.url, d.metadata_json
             FROM {schema}.documents_fts JOIN {schema}.documents d ON d.id = documents_fts.rowid
             WHERE documents_fts MATCH ?1 AND (?2 IS NULL OR d.domain = ?2)
             AND (?3 IS NULL OR d.country_code = ?3 OR (d.source_table = 'gdelt_pairs_daily' AND json_extract(d.metadata_json, '$.actor2_cc') = ?3))
             {exclude}
             ORDER BY {order} LIMIT ?4"
        ))?.query_map(params![terms, domain, country.map(str::to_ascii_uppercase), limit.min(MAX_ROWS)], |row| {
            Ok(BrainDocument { id: row.get(0)?, domain: row.get(1)?, source_table: row.get(2)?, country_code: row.get(3)?,
                ref_date: row.get(4)?, title: row.get(5)?, body: row.get(6)?, url: row.get(7)?, metadata_json: row.get(8)? })
        })?.collect()
    }

    pub fn snapshot_sources(&self) -> rusqlite::Result<Vec<String>> {
        self.0.prepare("SELECT substr(name, 6) FROM sqlite_master WHERE type = 'table' AND name GLOB 'snap_*' ORDER BY name")?
            .query_map([], |row| row.get(0))?.collect()
    }

    pub fn snapshots(
        &self,
        source: &str,
        limit: u32,
    ) -> rusqlite::Result<Option<Vec<Map<String, Value>>>> {
        if source.is_empty()
            || !source
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
        {
            return Err(rusqlite::Error::InvalidQuery);
        }
        self.optional_rows(&[&format!("snap_{source}")], limit)
    }

    /// None means an older bundle; Some(empty) means a present, empty relation.
    pub fn abi_rows(
        &self,
        dataset: AbiData,
        limit: u32,
    ) -> rusqlite::Result<Option<Vec<Map<String, Value>>>> {
        self.optional_rows(dataset.names(), limit)
    }

    fn optional_rows(
        &self,
        names: &[&str],
        limit: u32,
    ) -> rusqlite::Result<Option<Vec<Map<String, Value>>>> {
        for name in names {
            let found: bool = self.0.query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name = ?1 AND type IN ('table', 'view'))",
                [name], |row| row.get(0),
            )?;
            if !found {
                continue;
            }
            let mut stmt = self
                .0
                .prepare(&format!("SELECT * FROM \"{name}\" LIMIT ?1"))?;
            let columns: Vec<String> = stmt.column_names().map(str::to_owned).collect();
            let values = stmt
                .query_map([limit.min(MAX_ROWS)], |row| {
                    columns
                        .iter()
                        .enumerate()
                        .map(|(i, name)| {
                            let value = match row.get_ref(i)? {
                                ValueRef::Null => Value::Null,
                                ValueRef::Integer(n) => Value::from(n),
                                ValueRef::Real(n) => Value::from(n),
                                ValueRef::Text(s) => {
                                    Value::from(String::from_utf8(s.to_vec()).map_err(|e| {
                                        rusqlite::Error::FromSqlConversionFailure(
                                            i,
                                            rusqlite::types::Type::Text,
                                            Box::new(e),
                                        )
                                    })?)
                                }
                                ValueRef::Blob(bytes) => Value::from(bytes.to_vec()),
                            };
                            Ok((name.clone(), value))
                        })
                        .collect()
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            return Ok(Some(values));
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_older_brain_and_new_abi_relations_without_masking_errors() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("brain.sqlite");
        let writer = Connection::open(&path).unwrap();
        writer.execute_batch(
            "CREATE TABLE brain_meta(key, value);
             INSERT INTO brain_meta VALUES ('schema_version', '1');
             CREATE TABLE documents(id INTEGER PRIMARY KEY, domain, source_table, country_code, ref_date, title, body, url, metadata_json);
             CREATE VIRTUAL TABLE documents_fts USING fts5(title, body, content='documents', content_rowid='id');
             CREATE TABLE snap_rankings(row_json);
             INSERT INTO snap_rankings VALUES ('{}');
             INSERT INTO documents VALUES (1, 'rankings', 'rankings', 'BR', NULL, 'Brazil music', 'Trend', NULL, NULL);
             INSERT INTO documents VALUES (2, 'world_bank', 'country_indicators', 'BR', '2015', 'Brazil GDP', 'Older record', NULL, NULL);
             INSERT INTO documents VALUES (3, 'world_bank', 'country_indicators', 'BR', '2024', 'Brazil GDP', 'Newer record', NULL, NULL);
             INSERT INTO documents_fts(rowid, title, body) VALUES (1, 'Brazil music', 'Trend'), (2, 'Brazil GDP', 'Older record'), (3, 'Brazil GDP', 'Newer record');"
        ).unwrap();
        {
            let reader = BrainReader::open(&path).unwrap();
            assert_eq!(
                reader.metadata().unwrap()["schema_version"].as_deref(),
                Some("1")
            );
            assert_eq!(
                reader
                    .search("BRAZIL?", Some("rankings"), Some("br"), 3)
                    .unwrap()[0]
                    .title,
                "Brazil music"
            );
            assert!(reader.search("???", None, None, 3).unwrap().is_empty());
            assert_eq!(
                reader
                    .search("Brazil GDP", Some("world_bank"), Some("br"), 1)
                    .unwrap()[0]
                    .ref_date
                    .as_deref(),
                Some("2024")
            );
            assert_eq!(reader.snapshot_sources().unwrap(), ["rankings"]);
            assert_eq!(
                reader.snapshots("rankings", 1).unwrap().unwrap()[0]["row_json"],
                "{}"
            );
            assert!(reader.snapshots("does_not_exist", 1).unwrap().is_none());
            assert!(reader.snapshots("x\";bad", 1).is_err());
            assert!(reader.0.execute("DELETE FROM documents", []).is_err());
            for dataset in [
                AbiData::MepTemplates,
                AbiData::StageGateScorecards,
                AbiData::CategoryTracker,
                AbiData::OpportunityMapping,
                AbiData::CategoryTrackerBrands,
                AbiData::CategoryTrackerEntities,
                AbiData::OpportunityYoutubeCategories,
                AbiData::OpportunityCountries,
            ] {
                assert!(reader.abi_rows(dataset, 10).unwrap().is_none());
            }
        }
        writer
            .execute_batch(
                "CREATE TABLE mep_templates(label);
             INSERT INTO mep_templates VALUES ('creative brief');
             CREATE TABLE stage_gate_scorecards(score);
             INSERT INTO stage_gate_scorecards VALUES (3);
             CREATE VIEW abi_category_tracker AS SELECT 'music' AS category;
             CREATE VIEW abi_opportunity_mapping AS SELECT 'growth' AS idea;",
            )
            .unwrap();
        let reader = BrainReader::open(&path).unwrap();
        assert_eq!(
            reader.abi_rows(AbiData::MepTemplates, 1).unwrap().unwrap()[0]["label"],
            "creative brief"
        );
        assert_eq!(
            reader
                .abi_rows(AbiData::StageGateScorecards, 1)
                .unwrap()
                .unwrap()[0]["score"],
            3
        );
        assert_eq!(
            reader
                .abi_rows(AbiData::CategoryTracker, 1)
                .unwrap()
                .unwrap()[0]["category"],
            "music"
        );
        assert_eq!(
            reader
                .abi_rows(AbiData::OpportunityMapping, 1)
                .unwrap()
                .unwrap()[0]["idea"],
            "growth"
        );
        assert!(
            reader
                .abi_rows(AbiData::CategoryTracker, 0)
                .unwrap()
                .unwrap()
                .is_empty()
        );
        writer.execute_batch("DROP VIEW abi_category_tracker; CREATE VIEW abi_category_tracker AS SELECT missing FROM nowhere;").unwrap();
        assert!(reader.abi_rows(AbiData::CategoryTracker, 1).is_err());
    }

    #[test]
    fn reads_each_exported_abi_view_independently() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("brain.sqlite");
        let writer = Connection::open(&path).unwrap();
        writer.execute_batch(
            "CREATE TABLE snap_brand_coverage_monthly(ref_date, row_json);
             INSERT INTO snap_brand_coverage_monthly VALUES ('2026-12-01', '{\"brand\":\"Studio Azul\"}');
             CREATE VIEW v_category_tracker_brands AS
               SELECT json_extract(row_json, '$.brand') AS brand FROM snap_brand_coverage_monthly;
             CREATE VIEW v_category_tracker_entities AS SELECT 'Studio Azul' AS name;
             CREATE VIEW v_opportunity_youtube_categories AS SELECT '10' AS category_id;
             CREATE VIEW v_opportunity_countries AS SELECT 'BR' AS country_code WHERE 0;"
        ).unwrap();
        let reader = BrainReader::open(&path).unwrap();
        for (dataset, column, expected) in [
            (AbiData::CategoryTrackerBrands, "brand", "Studio Azul"),
            (AbiData::CategoryTrackerEntities, "name", "Studio Azul"),
            (AbiData::OpportunityYoutubeCategories, "category_id", "10"),
        ] {
            assert_eq!(
                reader.abi_rows(dataset, 1).unwrap().unwrap()[0][column],
                expected
            );
        }
        assert!(
            reader
                .abi_rows(AbiData::OpportunityCountries, 1)
                .unwrap()
                .unwrap()
                .is_empty()
        );
        writer.execute_batch("DROP VIEW v_opportunity_countries; CREATE VIEW v_opportunity_countries AS SELECT missing FROM nowhere;").unwrap();
        assert!(reader.abi_rows(AbiData::OpportunityCountries, 1).is_err());
    }
}
