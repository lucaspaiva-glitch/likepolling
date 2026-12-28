use std::{num::NonZeroU32, path::Path, sync::LazyLock};

use regex::Regex;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::{
    crypto::{CryptoError, decrypt_blob, encrypt_blob},
    license::{LicenseStatus, VerifiedLicense},
    platform::LocalKey,
};

mod gates;
pub use gates::{Benchmark, ConceptEvidence, GateVerdict, LaunchEvidence};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ExportMode {
    #[default]
    Default,
    Enterprise,
}

impl ExportMode {
    fn label(self, plain: &'static str, enterprise: &'static str) -> &'static str {
        match self {
            Self::Default => plain,
            Self::Enterprise => enterprise,
        }
    }
}

macro_rules! section {
    ($section:ident { $($field:ident: ($plain:literal, $enterprise:literal)),+ }) => {
        #[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
        #[serde(default)]
        pub struct $section { $(pub $field: String),+ }

        impl $section {
            fn rows(&self, mode: ExportMode) -> Vec<(&'static str, &str)> {
                vec![$((mode.label($plain, $enterprise), self.$field.as_str())),+]
            }
        }
    };
}

section!(Dna {
    roper_values: ("Guiding values", "Roper Values"),
    brand_ideal: ("What you stand for", "Brand Ideal"),
    personality: ("How you show up", "Brand Personality")
});

section!(Positioning {
    demand_segment: ("Who it's for", "Demand Segment"),
    functional_benefit: ("What people get", "Functional Benefit"),
    reasons_to_believe: ("What proves it", "Reasons to Believe (RTB)"),
    emotional_benefit: ("How people feel", "Emotional Benefit")
});

section!(Narrative {
    creative_idea: ("The idea", "Core Creative Idea"),
    consumer_insight: ("What people need", "Consumer Insight")
});

section!(Identity {
    brand_assets: ("Recognizable details", "Distinctive Brand Assets (DBAs)"),
    banned_claims: ("Claims to avoid", "Banned Claims")
});

section!(CreativeBrief {
    why: ("Why now", "Why do we want new creativity?"),
    audience: ("Who it's for", "Who are we talking to?"),
    ideal_and_idea: ("What you stand for", "Brand Ideal and Creative Idea"),
    insight: ("What people need", "Consumer Insight"),
    change: ("What should change", "Today vs. Desired Think / Feel / Do"),
    proof: ("What proves it", "Reasons to Believe (RTB)"),
    execution: ("Where and how", "Executional Considerations"),
    timing_budget: ("Timing and budget", "Timing & Budget"),
    decision_maker: ("Who decides", "Who Decides")
});

section!(ContentBrief {
    objectives: ("What success looks like", "Brand Objectives & KPIs"),
    priority: ("What comes first", "Strategic Priority"),
    platform: ("Where it belongs", "Brand Platform"),
    ideal_and_idea: ("What you stand for", "Brand Ideal & Creative Idea"),
    audience: ("Who it's for", "Consumer Type"),
    change: ("What should change", "Know / Feel / Do"),
    execution: ("Where and how", "Executional Considerations"),
    timing_budget: ("Timing and budget", "Timing & Budget"),
    decision_maker: ("Who decides", "Who Decides")
});

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(default)]
pub struct ThinkFeelDo {
    pub think: String,
    pub feel: String,
    pub do_next: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(default)]
pub struct GateTwo {
    pub shelf_standout: Option<bool>,
    pub findability: Option<bool>,
    pub brand_image: Option<bool>,
    pub brand_assets_match: Option<bool>,
}

impl GateTwo {
    pub fn verdict(&self) -> GateVerdict {
        let metrics = [self.shelf_standout, self.findability, self.brand_image];
        if metrics.iter().all(Option::is_none) && self.brand_assets_match.is_none() {
            return GateVerdict::WorkingDraft;
        }
        if metrics.iter().any(Option::is_none) {
            return GateVerdict::Optimize;
        }
        match metrics.iter().filter(|v| **v == Some(true)).count() {
            3 if self.brand_assets_match == Some(true) => GateVerdict::Go,
            2 | 3 => GateVerdict::Optimize,
            _ => GateVerdict::Redesign,
        }
    }
}

section!(MarketEvidence {
    period: ("Period", "Reporting Period"),
    awareness: ("Awareness", "Awareness"),
    penetration: ("How many people tried it", "Penetration / Recency"),
    frequency: ("How often", "Frequency (Past 7 Days)"),
    occasions: ("When and why", "Occasions / Needstates"),
    source_of_volume: ("Where sales came from", "Source of Volume"),
    barriers: ("What stopped people", "Barriers")
});

impl MarketEvidence {
    pub fn verdict(&self) -> GateVerdict {
        if self == &Self::default() {
            return GateVerdict::WorkingDraft;
        }
        if self
            .rows(ExportMode::Default)
            .iter()
            .all(|(_, v)| !missing(v))
        {
            GateVerdict::Go
        } else {
            GateVerdict::Optimize
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(default)]
pub struct InnovationAudit {
    pub opportunity_and_concept: String,
    pub concept_evidence: ConceptEvidence,
    pub pack_and_visual: GateTwo,
    pub launch_mix: String,
    pub launch_evidence: LaunchEvidence,
    pub in_market: String,
    pub market_evidence: MarketEvidence,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BrandGap {
    TooManyValues,
    WordyIdeal,
    IngredientOnlyBenefit,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(default)]
pub struct BrandBook {
    pub name: String,
    pub dna: Dna,
    pub positioning: Positioning,
    pub narrative: Narrative,
    pub identity: Identity,
    pub today: ThinkFeelDo,
    pub desired: ThinkFeelDo,
    pub creative_brief: CreativeBrief,
    pub branded_content_brief: ContentBrief,
    pub innovation: InnovationAudit,
}

impl BrandBook {
    pub fn brand_gaps(&self) -> Vec<BrandGap> {
        let mut gaps = vec![];
        if self
            .dna
            .roper_values
            .split([',', ';', '\n'])
            .filter(|s| !s.trim().is_empty())
            .count()
            > 2
        {
            gaps.push(BrandGap::TooManyValues);
        }
        if self.dna.brand_ideal.split_whitespace().count() > 6 {
            gaps.push(BrandGap::WordyIdeal);
        }
        let benefit = self.positioning.functional_benefit.trim().to_lowercase();
        let mentions_contents = ["contains ", "made with ", "ingredients:", "made from "]
            .iter()
            .any(|prefix| benefit.starts_with(prefix));
        let mentions_outcome = [
            " so ",
            " helps ",
            " lets ",
            " to help ",
            " so you ",
            " keeps ",
        ]
        .iter()
        .any(|word| benefit.contains(word));
        if mentions_contents && !mentions_outcome {
            gaps.push(BrandGap::IngredientOnlyBenefit);
        }
        gaps
    }

    pub fn export_markdown(&self, mode: ExportMode) -> String {
        let mut out = format!(
            "# {}\n",
            if self.name.trim().is_empty() {
                "Brand Book"
            } else {
                self.name.trim()
            }
        );
        let mut positioning = self.dna.rows(mode);
        positioning.extend(self.positioning.rows(mode));
        write_section(
            &mut out,
            mode.label(
                "What makes you different",
                "Values-Based Brand Positioning (VBB)",
            ),
            &positioning,
        );
        write_section(
            &mut out,
            mode.label("Your story", "Narrative"),
            &self.narrative.rows(mode),
        );
        write_section(
            &mut out,
            mode.label("Your look and voice", "Identity"),
            &self.identity.rows(mode),
        );

        write_section(
            &mut out,
            mode.label("Make a brief", "1-Page Creative / Campaign Brief"),
            &self.creative_rows(mode),
        );
        write_section(
            &mut out,
            mode.label("Brief a creator", "1-Page Branded Content Brief"),
            &self.branded_content_brief.rows(mode),
        );
        self.innovation.append_markdown(mode, &mut out);
        finish_export(out, mode)
    }

    pub fn export_creative_brief(&self, mode: ExportMode) -> String {
        let mut out = format!(
            "# {}\n",
            mode.label("Creative brief", "1-Page Creative / Campaign Brief")
        );
        write_section(
            &mut out,
            mode.label("Your plan", "Brief"),
            &self.creative_rows(mode),
        );
        finish_export(out, mode)
    }

    pub fn export_branded_content_brief(&self, mode: ExportMode) -> String {
        let mut out = format!(
            "# {}\n",
            mode.label("Creator brief", "1-Page Branded Content Brief")
        );
        write_section(
            &mut out,
            mode.label("Your plan", "Brief"),
            &self.branded_content_brief.rows(mode),
        );
        finish_export(out, mode)
    }

    fn creative_rows(&self, mode: ExportMode) -> Vec<(&'static str, &str)> {
        let mut creative = self.creative_brief.rows(mode);
        creative.extend([
            ("Think today", self.today.think.as_str()),
            ("Feel today", &self.today.feel),
            ("Do today", &self.today.do_next),
            ("Think next", &self.desired.think),
            ("Feel next", &self.desired.feel),
            ("Do next", &self.desired.do_next),
        ]);
        creative
    }
}

impl InnovationAudit {
    fn append_markdown(&self, mode: ExportMode, out: &mut String) {
        let gate = &self.pack_and_visual;
        let answer = |result| match result {
            Some(true) => "Yes",
            Some(false) => "No",
            None => "",
        };
        let numeric = |value: Option<f64>| {
            value
                .filter(|n| n.is_finite())
                .map(|n| n.to_string())
                .unwrap_or_default()
        };
        let benchmark = |value| match value {
            Some(Benchmark::High) => "High",
            Some(Benchmark::Low) => "Low",
            None => "",
        };
        let concept = &self.concept_evidence;
        let launch = &self.launch_evidence;
        let market = &self.market_evidence;
        let intent = numeric(concept.purchase_intent);
        let relevance = numeric(concept.relevance);
        let expensiveness = numeric(concept.expensiveness);
        let differentiation = numeric(concept.differentiation);
        let forecast = numeric(launch.forecast_percent);
        let within = numeric(launch.within_category_percent);
        let outside = numeric(launch.outside_category_percent);
        let estimated_volume = numeric(launch.estimated_volume());
        let cannibalization = numeric(launch.cannibalization_percent);
        let mut rows = vec![
            (
                mode.label("The opportunity", "Gate 1 — Opportunity and Concept"),
                self.opportunity_and_concept.as_str(),
            ),
            ("Idea decision", concept.verdict().as_str()),
            ("Observation", &concept.observation),
            ("First why", &concept.first_why),
            ("Root why", &concept.root_why),
            ("Benefit", &concept.benefit),
            (
                mode.label("Proof", "Reasons to Believe (RTB)"),
                &concept.proof,
            ),
            ("End line", &concept.end_line),
            (
                mode.label("Purchase intent", "Purchase-Intent Index (ITP)"),
                &intent,
            ),
            ("Relevance score", &relevance),
            ("Expensiveness score", &expensiveness),
            ("Differentiation score", &differentiation),
            (
                "Adds sales and protects the parent brand",
                answer(concept.incremental),
            ),
            ("Relevant", answer(concept.relevant)),
            ("New and different", answer(concept.different)),
            ("Who said yes", &concept.acceptors),
            ("Who said no", &concept.rejecters),
            (
                mode.label("Look and packaging", "Gate 2 — Pack and Visual Audit"),
                gate.verdict().as_str(),
            ),
            (
                mode.label("Stands out", "Shelf Stand-Out"),
                answer(gate.shelf_standout),
            ),
            ("Easy to find", answer(gate.findability)),
            (
                mode.label("Right impression", "Weighted Brand Image Attributes"),
                answer(gate.brand_image),
            ),
            (
                mode.label("Matches your look", "DBAs Match"),
                answer(gate.brand_assets_match),
            ),
            (
                mode.label("Launch plan", "Gate 3 — Mix Validation"),
                &self.launch_mix,
            ),
            ("Launch decision", launch.verdict().as_str()),
            ("Trial", benchmark(launch.trial)),
            ("Repeat", benchmark(launch.repeat)),
            ("Forecast vs. two-year target (%)", &forecast),
            ("Within-category sales (%)", &within),
            ("Outside-category sales (%)", &outside),
            ("Estimated volume after price change", &estimated_volume),
            ("Displaced sales (%)", &cannibalization),
            (
                mode.label("After launch", "Gate 4 — In-Market Tracker (GROW Funnel)"),
                &self.in_market,
            ),
            ("Tracking decision", market.verdict().as_str()),
        ];
        rows.extend(market.rows(mode));
        write_section(
            out,
            mode.label("Test an idea", "MEP 4-Gate Innovation Audit"),
            &rows,
        );
    }
}

fn missing(value: &str) -> bool {
    let value = value.trim();
    value.is_empty()
        || ["not supplied", "not verified", "unverified", "to confirm"]
            .iter()
            .any(|phrase| value.eq_ignore_ascii_case(phrase))
}

pub fn finish_export(text: String, mode: ExportMode) -> String {
    if mode == ExportMode::Enterprise {
        return text;
    }
    static JARGON: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r"\b(?:(?i:diagnosis(?:[ \t]*(?:->|→)[ \t]*strategy[ \t]*(?:->|→)[ \t]*tactics)?|business[ \t]+okrs?|brand[ \t]+dna|unverified|to[ \t]+confirm)|ABI|VBB|MEP|RTBs?|DBAs?|ITP|CLPT|STM|GROW|OKRs?)\b"
    ).expect("valid export terminology pattern")
    });
    JARGON
        .replace_all(&text, |cap: &regex::Captures<'_>| {
            match cap[0].to_ascii_lowercase().as_str() {
                "abi" => "brand framework",
                "vbb" => "brand positioning",
                "mep" => "marketing program",
                "rtb" => "proof point",
                "rtbs" => "proof points",
                "dba" => "recognizable brand cue",
                "dbas" => "recognizable brand cues",
                "itp" => "purchase intent",
                "clpt" => "trial and repeat test",
                "stm" => "sales forecast test",
                "grow" => "growth tracker",
                "okr" => "goal",
                "okrs" => "goals",
                "unverified" => "not checked",
                term if term.starts_with("brand") => "brand foundations",
                term if term.starts_with("business") && term.ends_with('s') => "business goals",
                term if term.starts_with("business") => "business goal",
                term if term.starts_with("to") => "to check",
                _ => "project context",
            }
        })
        .into_owned()
}

fn write_section(out: &mut String, heading: &str, rows: &[(&str, &str)]) {
    let mut filled = rows.iter().filter(|(_, value)| !missing(value)).peekable();
    if filled.peek().is_none() {
        return;
    }
    out.push_str(&format!("\n## {heading}\n\n"));
    for (label, value) in filled {
        out.push_str(&format!("- **{label}:** {}\n", value.trim()));
    }
}

#[derive(Debug, Error)]
pub enum BrandStoreError {
    #[error("Brand Book database error: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("Invalid Brand Book: {0}")]
    Data(#[from] serde_json::Error),
    #[error("Encrypted SQLite is unavailable")]
    CipherUnavailable,
    #[error("Invalid license receipt: {0}")]
    LicenseReceipt(#[from] CryptoError),
    #[error("Memory needs a non-empty ID and content, and a finite confidence.")]
    InvalidMemory,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
pub struct BrandFact {
    pub kind: String,
    pub value: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MemoryCategory {
    Taste,
    Workflow,
    Rule,
    Context,
}

impl MemoryCategory {
    fn as_str(self) -> &'static str {
        match self {
            Self::Taste => "taste",
            Self::Workflow => "workflow",
            Self::Rule => "rule",
            Self::Context => "context",
        }
    }

    fn from_str(value: &str) -> rusqlite::Result<Self> {
        match value {
            "taste" => Ok(Self::Taste),
            "workflow" => Ok(Self::Workflow),
            "rule" => Ok(Self::Rule),
            "context" => Ok(Self::Context),
            _ => Err(rusqlite::Error::InvalidQuery),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct PartnerMemoryEntry {
    pub id: String,
    pub category: MemoryCategory,
    pub content: String,
    pub confidence: f32,
    pub updated_at: i64,
}

pub struct BrandStore(Connection);

const RECEIPT_CONTEXT: &[u8] = b"Pocket Bot license receipt v1";

impl BrandStore {
    pub fn open(path: &Path, key: &LocalKey) -> Result<Self, BrandStoreError> {
        let db = Connection::open(path)?;
        let rc = unsafe {
            rusqlite::ffi::sqlite3_key(db.handle(), key.as_ptr().cast(), key.len() as i32)
        };
        if rc != rusqlite::ffi::SQLITE_OK {
            return Err(rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(rc), None).into());
        }
        let version: String = db.query_row("PRAGMA cipher_version", [], |row| row.get(0))?;
        if version.is_empty() {
            return Err(BrandStoreError::CipherUnavailable);
        }
        db.query_row("SELECT count(*) FROM sqlite_schema", [], |_| Ok(()))?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS brand_books (id TEXT PRIMARY KEY, body TEXT NOT NULL) WITHOUT ROWID;
             CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK (id = 1), body TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS pocket_license (version INTEGER PRIMARY KEY CHECK (version = 1), receipt BLOB NOT NULL);
             CREATE TABLE IF NOT EXISTS partner_memory (
                 id TEXT PRIMARY KEY NOT NULL,
                 category TEXT NOT NULL CHECK (category IN ('taste', 'workflow', 'rule', 'context')),
                 content TEXT NOT NULL,
                 confidence REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
                 updated_at INTEGER NOT NULL
             ) WITHOUT ROWID;
             CREATE TABLE IF NOT EXISTS brand_memory (
                 kind TEXT NOT NULL CHECK (kind IN ('color', 'font', 'tone', 'asset', 'banned')),
                 value TEXT NOT NULL COLLATE NOCASE,
                 PRIMARY KEY (kind, value)
             );"
        )?;
        Ok(Self(db))
    }

    pub fn partner_memory_list(&self) -> Result<Vec<PartnerMemoryEntry>, BrandStoreError> {
        let mut query = self.0.prepare(
            "SELECT id, category, content, confidence, updated_at FROM partner_memory
             ORDER BY updated_at DESC, id",
        )?;
        let entries = query.query_map([], |row| {
            Ok(PartnerMemoryEntry {
                id: row.get(0)?,
                category: MemoryCategory::from_str(row.get_ref(1)?.as_str()?)?,
                content: row.get(2)?,
                confidence: row.get(3)?,
                updated_at: row.get(4)?,
            })
        })?;
        Ok(entries.collect::<rusqlite::Result<_>>()?)
    }

    pub fn partner_memory_upsert(
        &self,
        mut entry: PartnerMemoryEntry,
    ) -> Result<PartnerMemoryEntry, BrandStoreError> {
        entry.content = entry.content.trim().to_owned();
        if entry.id.trim().is_empty() || entry.content.is_empty() || !entry.confidence.is_finite() {
            return Err(BrandStoreError::InvalidMemory);
        }
        entry.confidence = entry.confidence.clamp(0.0, 1.0);
        self.0.execute(
            "INSERT INTO partner_memory VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET category = excluded.category, content = excluded.content,
                 confidence = excluded.confidence, updated_at = excluded.updated_at",
            params![
                entry.id,
                entry.category.as_str(),
                entry.content,
                entry.confidence,
                entry.updated_at
            ],
        )?;
        Ok(entry)
    }

    pub fn partner_memory_delete(&self, id: &str) -> Result<bool, BrandStoreError> {
        Ok(self
            .0
            .execute("DELETE FROM partner_memory WHERE id = ?1", [id])?
            != 0)
    }

    pub fn brand_memory_add(&self, facts: &[BrandFact]) -> Result<(), BrandStoreError> {
        for fact in facts {
            let value = fact.value.trim();
            if !value.is_empty() {
                self.0.execute(
                    "INSERT OR IGNORE INTO brand_memory(kind, value) VALUES (?1, ?2)",
                    [fact.kind.as_str(), value],
                )?;
            }
        }
        Ok(())
    }

    pub fn brand_memory_list(&self) -> Result<Vec<BrandFact>, BrandStoreError> {
        let mut query = self
            .0
            .prepare("SELECT kind, value FROM brand_memory ORDER BY rowid")?;
        let facts = query.query_map([], |row| {
            Ok(BrandFact {
                kind: row.get(0)?,
                value: row.get(1)?,
            })
        })?;
        Ok(facts.collect::<rusqlite::Result<_>>()?)
    }

    pub fn license_status(&self, device_key: &LocalKey) -> Result<LicenseStatus, BrandStoreError> {
        let mut query = self
            .0
            .prepare("SELECT receipt FROM pocket_license WHERE version = 1")?;
        let mut rows = query.query([])?;
        let Some(row) = rows.next()? else {
            return Ok(LicenseStatus::default());
        };
        let receipt: Vec<u8> = row.get(0)?;
        let Ok(plain) = decrypt_blob(device_key, &receipt, RECEIPT_CONTEXT) else {
            return Ok(LicenseStatus::default());
        };
        let Some(serial) = plain.strip_prefix(b"unlocked") else {
            return Ok(LicenseStatus::default());
        };
        let copy_number = match serial {
            [] => None,
            &[a, b, c, d] => match NonZeroU32::new(u32::from_be_bytes([a, b, c, d])) {
                Some(number) => Some(number),
                None => return Ok(LicenseStatus::default()),
            },
            _ => return Ok(LicenseStatus::default()),
        };
        Ok(LicenseStatus {
            unlocked: true,
            copy_number,
        })
    }

    pub fn save_license_receipt(
        &self,
        license: VerifiedLicense,
        device_key: &LocalKey,
    ) -> Result<(), BrandStoreError> {
        if let Some(number) = license.copy_number() {
            let mut proof = *b"unlocked\0\0\0\0";
            proof[8..].copy_from_slice(&number.get().to_be_bytes());
            self.write_license_receipt(device_key, &proof)
        } else {
            self.write_license_receipt(device_key, b"unlocked")
        }
    }

    pub fn prepare_license_receipt(&self, device_key: &LocalKey) -> Result<(), BrandStoreError> {
        self.write_license_receipt(device_key, b"pending!")
    }

    fn write_license_receipt(
        &self,
        device_key: &LocalKey,
        proof: &[u8],
    ) -> Result<(), BrandStoreError> {
        let receipt = encrypt_blob(device_key, proof, RECEIPT_CONTEXT)?;
        self.0
            .execute("INSERT INTO pocket_license VALUES (1, ?1) ON CONFLICT(version) DO UPDATE SET receipt = excluded.receipt", [&receipt])?;
        Ok(())
    }

    pub fn save(&self, id: &str, book: &BrandBook) -> Result<(), BrandStoreError> {
        let body = zeroize::Zeroizing::new(serde_json::to_string(book)?);
        self.0.execute("INSERT INTO brand_books (id, body) VALUES (?1, ?2) ON CONFLICT(id) DO UPDATE SET body = excluded.body", params![id, body.as_str()])?;
        Ok(())
    }

    pub fn load(&self, id: &str) -> Result<Option<BrandBook>, BrandStoreError> {
        let mut query = self
            .0
            .prepare("SELECT body FROM brand_books WHERE id = ?1")?;
        let mut rows = query.query([id])?;
        let Some(row) = rows.next()? else {
            return Ok(None);
        };
        Ok(Some(serde_json::from_str(
            row.get_ref(0)?.as_str().map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    0,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
        )?))
    }

    pub fn save_workspace(
        &mut self,
        state: &serde_json::Value,
        books: &std::collections::BTreeMap<String, BrandBook>,
    ) -> Result<(), BrandStoreError> {
        let tx = self.0.transaction()?;
        let state = zeroize::Zeroizing::new(serde_json::to_string(state)?);
        tx.execute("INSERT INTO workspace VALUES (1, ?1) ON CONFLICT(id) DO UPDATE SET body = excluded.body", [state.as_str()])?;
        tx.execute("DELETE FROM brand_books", [])?;
        for (id, book) in books {
            let body = zeroize::Zeroizing::new(serde_json::to_string(book)?);
            tx.execute("INSERT INTO brand_books VALUES (?1, ?2) ON CONFLICT(id) DO UPDATE SET body = excluded.body", params![id, body.as_str()])?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn load_workspace(&self) -> Result<Option<serde_json::Value>, BrandStoreError> {
        let mut query = self.0.prepare("SELECT body FROM workspace WHERE id = 1")?;
        let mut rows = query.query([])?;
        let Some(row) = rows.next()? else {
            return Ok(None);
        };
        let body = zeroize::Zeroizing::new(row.get::<_, String>(0)?);
        Ok(Some(serde_json::from_str(&body)?))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_legacy_unlock_receipts_without_a_serial() {
        let directory = tempfile::tempdir().unwrap();
        let key = crate::crypto::new_local_key().unwrap();
        let store = BrandStore::open(&directory.path().join("brand-book.sqlite"), &key).unwrap();
        store.write_license_receipt(&key, b"unlocked").unwrap();
        assert_eq!(
            store.license_status(&key).unwrap(),
            LicenseStatus {
                unlocked: true,
                copy_number: None
            }
        );
    }
    use crate::crypto::new_local_key;

    #[test]
    fn partner_memory_is_encrypted_and_supports_edit_and_delete() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("books.sqlite");
        let key = new_local_key().unwrap();
        let mut entry = PartnerMemoryEntry {
            id: "first".into(),
            category: MemoryCategory::Taste,
            content: "A synthetic private preference".into(),
            confidence: 1.5,
            updated_at: 10,
        };
        {
            let store = BrandStore::open(&path, &key).unwrap();
            assert!(store.partner_memory_list().unwrap().is_empty());
            assert_eq!(
                store
                    .partner_memory_upsert(entry.clone())
                    .unwrap()
                    .confidence,
                1.0
            );
        }
        let raw = std::fs::read(&path).unwrap();
        assert!(
            !raw.windows(entry.content.len())
                .any(|bytes| bytes == entry.content.as_bytes())
        );
        let store = BrandStore::open(&path, &key).unwrap();
        assert_eq!(
            store.partner_memory_list().unwrap()[0].content,
            entry.content
        );
        entry.category = MemoryCategory::Workflow;
        entry.confidence = -0.5;
        entry.updated_at += 1;
        let saved = store.partner_memory_upsert(entry.clone()).unwrap();
        assert_eq!(saved.confidence, 0.0);
        assert_eq!(store.partner_memory_list().unwrap(), vec![saved.clone()]);
        entry.content = " ".into();
        assert!(matches!(
            store.partner_memory_upsert(entry),
            Err(BrandStoreError::InvalidMemory)
        ));
        assert!(store.partner_memory_delete(&saved.id).unwrap());
        assert!(!store.partner_memory_delete(&saved.id).unwrap());
        assert!(store.partner_memory_list().unwrap().is_empty());
    }

    #[test]
    fn encrypted_store_round_trips_and_rejects_wrong_key() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("books.sqlite");
        let key = new_local_key().unwrap();
        let book = BrandBook {
            name: "test private title".into(),
            ..Default::default()
        };
        {
            let store = BrandStore::open(&path, &key).unwrap();
            assert!(store.load("missing").unwrap().is_none());
            store.save("book", &book).unwrap();
        }
        let raw = std::fs::read(&path).unwrap();
        assert!(!raw.starts_with(b"SQLite format 3"));
        assert!(
            !raw.windows(book.name.len())
                .any(|bytes| bytes == book.name.as_bytes())
        );
        assert!(BrandStore::open(&path, &new_local_key().unwrap()).is_err());
        assert_eq!(
            BrandStore::open(&path, &key).unwrap().load("book").unwrap(),
            Some(book)
        );
    }

    #[test]
    fn markdown_skips_missing_fields_and_exposes_enterprise_only_on_request() {
        assert_eq!(
            BrandBook::default().export_markdown(ExportMode::Default),
            "# Brand Book\n"
        );
        let mut book = BrandBook {
            name: "Test".into(),
            ..Default::default()
        };
        book.positioning.reasons_to_believe = "Measured results for RTB".into();
        book.positioning.functional_benefit = "unverified".into();
        book.today.think = "Not for me".into();
        book.innovation.launch_mix = "Try two channels".into();
        book.innovation.concept_evidence.purchase_intent = Some(101.0);
        let plain = book.export_markdown(ExportMode::Default);
        for forbidden in [
            "Diagnosis",
            "Business OKR",
            "Brand DNA",
            "RTB",
            "ITP",
            "unverified",
            "to confirm",
            "Feel today",
            "What people get",
        ] {
            assert!(!plain.contains(forbidden), "{forbidden}");
        }
        assert!(plain.contains("What proves it"));
        assert!(plain.contains("Measured results for proof point"));
        assert!(plain.contains("Think today"));
        let enterprise = book.export_markdown(ExportMode::Enterprise);
        assert!(enterprise.contains("Reasons to Believe (RTB)"));
        assert!(enterprise.contains("MEP 4-Gate Innovation Audit"));
        assert!(enterprise.contains("Purchase-Intent Index (ITP)"));
        assert_eq!(
            BrandBook::default().export_branded_content_brief(ExportMode::Default),
            "# Creator brief\n"
        );
        assert!(
            book.export_creative_brief(ExportMode::Default)
                .contains("Think today")
        );
    }

    #[test]
    fn audit_uses_all_three_metrics_and_brand_match() {
        let mut gate = GateTwo::default();
        assert_eq!(gate.verdict(), GateVerdict::WorkingDraft);
        gate.shelf_standout = Some(true);
        assert_eq!(gate.verdict(), GateVerdict::Optimize);
        gate.findability = Some(true);
        gate.brand_image = Some(true);
        gate.brand_assets_match = Some(false);
        assert_eq!(gate.verdict(), GateVerdict::Optimize);
        gate.brand_assets_match = Some(true);
        assert_eq!(gate.verdict(), GateVerdict::Go);
        gate.findability = Some(false);
        assert_eq!(gate.verdict(), GateVerdict::Optimize);
        gate.brand_image = Some(false);
        assert_eq!(gate.verdict(), GateVerdict::Redesign);
    }

    #[test]
    fn brand_linter_reports_only_supported_gaps() {
        let mut book = BrandBook::default();
        assert!(book.brand_gaps().is_empty());
        book.dna.roper_values = "Freedom, Care; Curiosity".into();
        book.dna.brand_ideal = "One Two Three Four Five Six Seven".into();
        book.positioning.functional_benefit = "Made with oats".into();
        assert_eq!(
            book.brand_gaps(),
            [
                BrandGap::TooManyValues,
                BrandGap::WordyIdeal,
                BrandGap::IngredientOnlyBenefit
            ]
        );
        book.positioning
            .functional_benefit
            .push_str(" so you stay full");
        assert!(!book.brand_gaps().contains(&BrandGap::IngredientOnlyBenefit));
    }

    #[test]
    fn market_gate_distinguishes_missing_and_present_observations() {
        assert_eq!(
            MarketEvidence::default().verdict(),
            GateVerdict::WorkingDraft
        );
        let mut evidence = MarketEvidence {
            period: "January".into(),
            awareness: "10%".into(),
            penetration: "Two buyers".into(),
            frequency: "Once".into(),
            occasions: "After work".into(),
            source_of_volume: "New customers".into(),
            barriers: "to confirm".into(),
        };
        assert_eq!(evidence.verdict(), GateVerdict::Optimize);
        evidence.barriers = "Price".into();
        assert_eq!(evidence.verdict(), GateVerdict::Go);
    }
}
