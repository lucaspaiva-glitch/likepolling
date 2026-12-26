use std::path::Path;

use rusqlite::{Connection, OpenFlags, params};
use serde::Deserialize;
use serde_json::json;

#[derive(Clone, Copy)]
enum Feed {
    Worldwide,
    Trending,
    Music,
    Education,
    News,
}

impl Feed {
    const ALL: [Self; 5] = [
        Self::Worldwide,
        Self::Trending,
        Self::Music,
        Self::Education,
        Self::News,
    ];

    fn endpoint(self) -> &'static str {
        match self {
            Self::Worldwide => "/api/v1/worldwide",
            Self::Trending => "/api/v1/trending?country=US",
            Self::Music => "/api/v1/music?country=US",
            Self::Education => "/api/v1/education?country=US",
            Self::News => "/api/v1/news?country=US",
        }
    }

    fn source(
        self,
    ) -> (
        &'static str,
        &'static str,
        &'static str,
        Option<&'static str>,
    ) {
        match self {
            Self::Worldwide => ("rankings", "youtube_worldwide", "Worldwide Trending", None),
            Self::Trending => ("rankings", "youtube_trending", "Trending", Some("US")),
            Self::Music => ("rankings", "youtube_music_chart", "Music", Some("US")),
            Self::Education => ("rankings", "education_videos", "Education", Some("US")),
            Self::News => ("news", "news_world", "News", Some("US")),
        }
    }
}

#[derive(Deserialize)]
struct Payload {
    updated_at: Option<String>,
    #[serde(default)]
    country: Option<String>,
    #[serde(alias = "videos")]
    items: Vec<Item>,
}

#[derive(Deserialize)]
struct Item {
    rank: u32,
    title: String,
    video_id: Option<String>,
    channel_title: Option<String>,
    subject: Option<String>,
    views_per_hour: Option<f64>,
    views_per_day: Option<f64>,
    like_rate: Option<f64>,
    link: Option<String>,
    source: Option<String>,
    title_en: Option<String>,
    published_at: Option<String>,
}

fn tiny(s: &str, limit: usize) -> String {
    s.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(limit)
        .collect()
}

fn news_url(link: &str) -> bool {
    url::Url::parse(link).is_ok_and(|u| {
        matches!(u.scheme(), "http" | "https")
            && u.host_str().is_some_and(|host| {
                !["wikipedia.org", "wikidata.org"].iter().any(|site| {
                    host == *site
                        || host
                            .strip_suffix(site)
                            .is_some_and(|prefix| prefix.ends_with('.'))
                })
            })
    })
}

const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS brain_meta (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS documents (
        id INTEGER PRIMARY KEY, doc_key TEXT UNIQUE NOT NULL, domain TEXT NOT NULL,
        source_table TEXT NOT NULL, country_code TEXT, ref_date TEXT, title TEXT NOT NULL,
        body TEXT NOT NULL, url TEXT, metadata_json TEXT
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
        title, body, domain, source_table, country_code,
        content='documents', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
    );
    CREATE TRIGGER IF NOT EXISTS documents_ai AFTER INSERT ON documents BEGIN
        INSERT INTO documents_fts(rowid,title,body,domain,source_table,country_code)
        VALUES (new.id,new.title,new.body,new.domain,new.source_table,new.country_code);
    END;
    CREATE TRIGGER IF NOT EXISTS documents_au AFTER UPDATE ON documents BEGIN
        INSERT INTO documents_fts(documents_fts,rowid,title,body,domain,source_table,country_code)
        VALUES ('delete',old.id,old.title,old.body,old.domain,old.source_table,old.country_code);
        INSERT INTO documents_fts(rowid,title,body,domain,source_table,country_code)
        VALUES (new.id,new.title,new.body,new.domain,new.source_table,new.country_code);
    END;
";

const APPLICATION_ID: i64 = 0x4c504252;

pub fn open_cache(path: &Path) -> rusqlite::Result<super::BrainReader> {
    let reader = super::BrainReader::open(path)?;
    let id: i64 = reader
        .0
        .pragma_query_value(None, "application_id", |r| r.get(0))?;
    if id != APPLICATION_ID {
        return Err(rusqlite::Error::InvalidQuery);
    }
    Ok(reader)
}

fn refresh_db(path: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_WRITE
            | OpenFlags::SQLITE_OPEN_CREATE
            | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )?;
    db.busy_timeout(std::time::Duration::ZERO)?;
    let id: i64 = db.pragma_query_value(None, "application_id", |r| r.get(0))?;
    if id == 0 {
        let populated: bool =
            db.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_schema)", [], |r| {
                r.get(0)
            })?;
        if populated {
            return Err(rusqlite::Error::InvalidQuery);
        }
    } else if id != APPLICATION_ID {
        return Err(rusqlite::Error::InvalidQuery);
    }
    Ok(db)
}

fn apply(path: &Path, feeds: Vec<(Feed, Payload)>) -> rusqlite::Result<()> {
    if !feeds
        .iter()
        .any(|(_, p)| p.updated_at.is_some() && !p.items.is_empty())
    {
        return Ok(());
    }
    let mut db = refresh_db(path)?;
    let tx = db.transaction()?;
    tx.pragma_update(None, "application_id", APPLICATION_ID)?;
    tx.execute_batch(SCHEMA)?;
    let mut changed = 0;
    for (feed, payload) in feeds {
        let (domain, table, category, country) = feed.source();
        if country != payload.country.as_deref() {
            continue;
        }
        let Some(updated) = payload
            .updated_at
            .as_deref()
            .filter(|s| s.is_ascii() && (10..=40).contains(&s.len()))
        else {
            continue;
        };
        let valid: bool =
            tx.query_row("SELECT julianday(?1) IS NOT NULL", [updated], |r| r.get(0))?;
        if !valid {
            continue;
        }
        let mut upsert = tx.prepare(
            "INSERT INTO documents (doc_key,domain,source_table,country_code,ref_date,title,body,url,metadata_json)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
             ON CONFLICT(doc_key) DO UPDATE SET ref_date=excluded.ref_date, title=excluded.title,
                 body=excluded.body, url=excluded.url, metadata_json=excluded.metadata_json
             WHERE julianday(json_extract(excluded.metadata_json, '$.fetched_at')) >
                   julianday(json_extract(documents.metadata_json, '$.fetched_at'))",
        )?;
        for item in payload.items.into_iter().take(50) {
            let title = tiny(&item.title, 200);
            if title.is_empty() || !(1..=50).contains(&item.rank) {
                continue;
            }
            let (key, url, ref_date, body, metadata) = if matches!(feed, Feed::News) {
                let Some(link) = item
                    .link
                    .as_deref()
                    .filter(|s| s.len() <= 1500 && news_url(s))
                else {
                    continue;
                };
                (
                    json!([country, link]),
                    link.to_owned(),
                    item.published_at
                        .as_deref()
                        .and_then(|s| s.get(..10))
                        .unwrap_or(&updated[..10]),
                    format!(
                        "News · United States\n{}\n{}",
                        tiny(item.source.as_deref().unwrap_or_default(), 100),
                        tiny(item.title_en.as_deref().unwrap_or_default(), 200)
                    ),
                    json!({"rank":item.rank,"country_code":country,"link":link,"fetched_at":updated}),
                )
            } else {
                let Some(video_id) = item.video_id.as_deref().filter(|s| {
                    s.len() == 11
                        && s.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
                }) else {
                    continue;
                };
                let hook_end = [" | ", " — ", " – ", " - "]
                    .into_iter()
                    .filter_map(|separator| title.find(separator))
                    .min()
                    .unwrap_or(title.len());
                let hook = tiny(&title[..hook_end], 100);
                let channel = tiny(item.channel_title.as_deref().unwrap_or_default(), 100);
                let mut topics = vec![category, hook.as_str()];
                let subject = tiny(item.subject.as_deref().unwrap_or_default(), 100);
                if !subject.is_empty() {
                    topics.push(&subject);
                }
                let hourly = item.views_per_hour.filter(|n| *n >= 0.0);
                let daily = item
                    .views_per_day
                    .filter(|n| *n >= 0.0)
                    .or_else(|| hourly.map(|n| n * 24.0));
                let like_rate = item.like_rate.filter(|n| *n >= 0.0);
                let momentum = hourly.map(|_| "View momentum");
                let mut body = format!(
                    "YouTube · {category}\nRank {}{}\n{channel}\nTopics: {}\nTitle hook: {hook}",
                    item.rank,
                    if country.is_some() {
                        " · United States"
                    } else {
                        ""
                    },
                    topics.join("; ")
                );
                if let (Some(hourly), Some(daily)) = (hourly, daily) {
                    body.push_str(&format!(
                        "\nView momentum: {hourly} views per hour; {daily} views per day"
                    ));
                }
                if let Some(rate) = like_rate {
                    body.push_str(&format!("\nLike rate: {:.2}%", rate * 100.0));
                }
                (
                    country.map_or_else(|| json!([item.rank]), |code| json!([code, item.rank])),
                    format!("https://www.youtube.com/watch?v={video_id}"),
                    &updated[..10],
                    body,
                    json!({"rank":item.rank,"country_code":country,"video_id":video_id,"category":category,
                        "channel_title":channel,"topics":topics,"hook":hook,"momentum":momentum,
                        "views_per_hour":hourly,"views_per_day":daily,"like_rate":like_rate,"fetched_at":updated}),
                )
            };
            changed += upsert.execute(params![
                format!("{table}:{key}"),
                domain,
                table,
                country,
                ref_date,
                title,
                body,
                url,
                metadata.to_string()
            ])?;
        }
    }
    if changed > 0 {
        tx.execute("INSERT INTO brain_meta VALUES ('last_updated_at', strftime('%Y-%m-%dT%H:%M:%fZ','now'))
            ON CONFLICT(key) DO UPDATE SET value=excluded.value", [])?;
    }
    tx.commit()
}

async fn collect<F, Fut, E>(mut fetch: F) -> Vec<(Feed, Payload)>
where
    F: FnMut(&'static str) -> Fut,
    Fut: Future<Output = Result<Vec<u8>, E>>,
{
    let mut feeds = Vec::new();
    for feed in Feed::ALL {
        let body = match fetch(feed.endpoint()).await {
            Ok(body) => body,
            Err(_) if matches!(feed, Feed::Worldwide) => break,
            Err(_) => continue,
        };
        if let Ok(payload) = serde_json::from_slice(&body) {
            feeds.push((feed, payload));
        }
    }
    feeds
}

#[cfg(feature = "network")]
pub async fn fetch_deltas() -> impl FnOnce(std::path::PathBuf) + Send + use<> {
    let feeds = if let Ok(client) = crate::net::BrainApiClient::new() {
        collect(|endpoint| client.get_bytes(endpoint)).await
    } else {
        Vec::new()
    };
    move |path| {
        let _ = apply(&path, feeds);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::brain::BrainReader;
    use std::{
        future::ready,
        pin::pin,
        task::{Context, Poll, Waker},
    };

    fn payload(title: &str, at: &str) -> Payload {
        serde_json::from_value(json!({
            "country": "US", "updated_at": at, "items": [{
                "rank": 1, "title": title, "video_id": "abcdefghijk", "channel_title": "Star Channel",
                "views_per_hour": 1200, "views_per_day": 28800, "like_rate": 0.05,
                "thumbnail_url": "https://example.com/not-fetched.jpg",
                "private": "never indexed"
            }]
        })).unwrap()
    }

    fn immediate<T>(future: impl Future<Output = T>) -> T {
        match pin!(future).poll(&mut Context::from_waker(Waker::noop())) {
            Poll::Ready(output) => output,
            Poll::Pending => panic!("deterministic fetch was not ready"),
        }
    }

    #[test]
    fn refresh_applies_fresh_text_once_and_replaces_the_fts_record() {
        let dir = tempfile::tempdir().unwrap();
        let cache = dir.path().join("cache.sqlite");
        let endpoint = "/api/v1/trending?country=US";
        let first = "2026-12-22T00:00:00Z";
        let second = "2026-12-22T03:00:00Z";
        let submit = |title, date| {
            let feeds = immediate(collect(|path| {
                assert!(crate::net::api_url(path).is_ok());
                ready(Ok::<_, ()>(if path == endpoint {
                    serde_json::to_vec(&json!({"country":"US","updated_at":date,
                        "items":[{"rank":1,"title":title,"video_id":"abcdefghijk","views_per_hour":1200}]})).unwrap()
                } else {
                    b"malformed".to_vec()
                }))
            }));
            apply(&cache, feeds).unwrap();
        };
        submit("Lunar radio — Official video", first);
        let reader = open_cache(&cache).unwrap();
        let docs = reader
            .search(
                "rank 1 lunar radio momentum",
                Some("rankings"),
                Some("us"),
                10,
            )
            .unwrap();
        assert_eq!(docs.len(), 1);
        let id = docs[0].id;
        assert_eq!(
            docs[0].url.as_deref(),
            Some("https://www.youtube.com/watch?v=abcdefghijk")
        );
        let meta: serde_json::Value =
            serde_json::from_str(docs[0].metadata_json.as_deref().unwrap()).unwrap();
        assert_eq!(meta["hook"], "Lunar radio");
        assert_eq!(meta["views_per_day"], 28800.0);
        assert!(
            reader.metadata().unwrap()["last_updated_at"]
                .as_deref()
                .unwrap()
                .ends_with('Z')
        );
        let db = refresh_db(&cache).unwrap();
        db.execute(
            "UPDATE brain_meta SET value='unchanged' WHERE key='last_updated_at'",
            [],
        )
        .unwrap();
        submit("duplicate should not replace", first);
        assert_eq!(
            reader.metadata().unwrap()["last_updated_at"].as_deref(),
            Some("unchanged")
        );
        submit("Ocean laboratories", second);
        submit("older should not replace", first);
        assert!(reader.search("lunar", None, None, 10).unwrap().is_empty());
        assert_eq!(
            reader.search("ocean laboratories", None, None, 10).unwrap()[0].id,
            id
        );
        assert_ne!(
            reader.metadata().unwrap()["last_updated_at"].as_deref(),
            Some("unchanged")
        );
        assert_eq!(
            db.query_row("SELECT count(*) FROM documents", [], |r| r.get::<_, u32>(0))
                .unwrap(),
            1
        );
    }

    #[test]
    fn older_cached_news_does_not_replace_newer_bundle_coverage() {
        let dir = tempfile::tempdir().unwrap();
        let bundle = dir.path().join("bundle.sqlite");
        let cache = dir.path().join("cache.sqlite");
        let news = |title_en, updated_at| {
            serde_json::from_value(json!({
                "country":"US","updated_at":updated_at,
                "items":[{"rank":1,"title":"Lunar news","title_en":title_en,
                    "link":"https://example.com/story","published_at":"2026-12-19T00:00:00Z"}]
            }))
            .unwrap()
        };
        apply(
            &bundle,
            vec![(Feed::News, news("Newer reporting", "2026-12-22T03:00:00Z"))],
        )
        .unwrap();
        apply(
            &cache,
            vec![(Feed::News, news("Older reporting", "2026-12-22T00:00:00Z"))],
        )
        .unwrap();
        let reader = BrainReader::open(&bundle).unwrap();
        let docs = reader
            .search_with_refresh(&bundle, &cache, "lunar", Some("news"), Some("US"), 10)
            .unwrap();
        assert_eq!(docs.len(), 1);
        assert!(docs[0].body.contains("Newer reporting"));
        assert_eq!(docs[0].ref_date.as_deref(), Some("2026-12-19"));
    }

    #[test]
    fn refresh_keeps_bundle_matches_for_metadata_the_feed_omits() {
        let dir = tempfile::tempdir().unwrap();
        let bundle = dir.path().join("bundle.sqlite");
        let cache = dir.path().join("cache.sqlite");
        apply(
            &bundle,
            vec![(
                Feed::Music,
                payload("Moonlit Sessions", "2026-12-22T00:00:00Z"),
            )],
        )
        .unwrap();
        refresh_db(&bundle)
            .unwrap()
            .execute("UPDATE documents SET body = body || '\nBrazilian jazz'", [])
            .unwrap();
        apply(
            &cache,
            vec![(
                Feed::Music,
                payload("Moonlit Sessions — New Cut", "2026-12-22T03:00:00Z"),
            )],
        )
        .unwrap();
        let reader = BrainReader::open(&bundle).unwrap();
        let search = |query| {
            reader
                .search_with_refresh(&bundle, &cache, query, Some("rankings"), Some("US"), 10)
                .unwrap()
        };
        let genre = search("Brazilian jazz");
        assert_eq!(genre.len(), 1);
        assert_eq!(genre[0].title, "Moonlit Sessions");
        let common = search("Moonlit Sessions");
        assert_eq!(common.len(), 1);
        assert_eq!(common[0].title, "Moonlit Sessions — New Cut");
    }

    #[test]
    fn promoted_video_appears_only_at_its_new_rank_in_the_same_chart_and_country() {
        let dir = tempfile::tempdir().unwrap();
        let bundle = dir.path().join("bundle.sqlite");
        let cache = dir.path().join("cache.sqlite");
        let mut old = payload("Moonlit Sessions", "2026-12-22T00:00:00Z");
        old.items[0].rank = 18;
        apply(
            &bundle,
            vec![
                (Feed::Trending, old),
                (
                    Feed::Music,
                    payload("Moonlit Sessions", "2026-12-22T00:00:00Z"),
                ),
            ],
        )
        .unwrap();
        refresh_db(&bundle).unwrap().execute(
            "INSERT INTO documents(doc_key, domain, source_table, country_code, ref_date, title, body, url, metadata_json)
             SELECT 'youtube_trending:[\"GB\",18]', domain, source_table, 'GB', ref_date, title, body, url, metadata_json
             FROM documents WHERE source_table = 'youtube_trending'",
            [],
        ).unwrap();
        apply(
            &cache,
            vec![(
                Feed::Trending,
                payload("Moonlit Sessions", "2026-12-22T03:00:00Z"),
            )],
        )
        .unwrap();
        let reader = BrainReader::open(&bundle).unwrap();
        let docs = reader
            .search_with_refresh(
                &bundle,
                &cache,
                "Moonlit Sessions",
                Some("rankings"),
                None,
                10,
            )
            .unwrap();
        assert_eq!(docs.len(), 3);
        assert_eq!(docs[0].source_table, "youtube_trending");
        assert_eq!(docs[0].country_code.as_deref(), Some("US"));
        let meta: serde_json::Value =
            serde_json::from_str(docs[0].metadata_json.as_deref().unwrap()).unwrap();
        assert_eq!(meta["rank"], 1);
        assert!(
            docs.iter()
                .any(|doc| doc.source_table == "youtube_music_chart")
        );
        assert!(
            docs.iter()
                .any(|doc| doc.country_code.as_deref() == Some("GB"))
        );
    }

    #[test]
    fn refresh_overlay_keeps_snapshots_read_only_and_works_offline() {
        let dir = tempfile::tempdir().unwrap();
        let bundle = dir.path().join("bundle.sqlite");
        let cache = dir.path().join("cache.sqlite");
        apply(
            &bundle,
            vec![(
                Feed::Trending,
                payload("Lunar base", "2026-12-22T00:00:00Z"),
            )],
        )
        .unwrap();
        let db = refresh_db(&bundle).unwrap();
        db.execute_batch(
            "CREATE TABLE snap_youtube_trending (row_json TEXT);
            INSERT INTO snap_youtube_trending VALUES ('original snapshot');",
        )
        .unwrap();
        drop(db);
        let before = std::fs::read(&bundle).unwrap();
        let reader = BrainReader::open(&bundle).unwrap();
        let search = |term| {
            reader
                .search_with_refresh(&bundle, &cache, term, None, None, 10)
                .unwrap()
        };
        let feeds = immediate(collect(|_| ready(Err::<Vec<u8>, _>("offline"))));
        apply(&cache, feeds).unwrap();
        assert!(!cache.exists());
        assert_eq!(search("lunar")[0].title, "Lunar base");
        apply(
            &cache,
            vec![(
                Feed::Trending,
                payload("Oceans rising", "2026-12-22T03:00:00Z"),
            )],
        )
        .unwrap();
        assert_eq!(search("lunar")[0].title, "Lunar base");
        assert_eq!(search("oceans")[0].title, "Oceans rising");
        let feeds = immediate(collect(|_| ready(Err::<Vec<u8>, _>("offline again"))));
        apply(&cache, feeds).unwrap();
        assert_eq!(search("oceans")[0].title, "Oceans rising");
        assert_eq!(
            reader.snapshots("youtube_trending", 10).unwrap().unwrap()[0]["row_json"],
            "original snapshot"
        );
        assert_eq!(std::fs::read(&bundle).unwrap(), before);
    }

    #[test]
    fn public_refresh_never_writes_private_store_or_indexes_unknown_fields() {
        let dir = tempfile::tempdir().unwrap();
        let private = dir.path().join("brand-book.sqlite");
        let key = crate::crypto::new_local_key().unwrap();
        let mut store = crate::brand_book::BrandStore::open(&private, &key).unwrap();
        store
            .save_workspace(
                &json!({"books":{"private":"private brand strategy"}}),
                &Default::default(),
            )
            .unwrap();
        let memory = store
            .partner_memory_upsert(crate::brand_book::PartnerMemoryEntry {
                id: "first".into(),
                category: crate::brand_book::MemoryCategory::Taste,
                content: "private channel preferences".into(),
                confidence: 0.5,
                updated_at: 10,
            })
            .unwrap();
        let before = std::fs::read(&private).unwrap();
        let feed = || {
            vec![(
                Feed::Trending,
                payload("Public video", "2026-12-22T00:00:00Z"),
            )]
        };
        assert!(apply(&private, feed()).is_err());
        let cache = dir.path().join("cache.sqlite");
        apply(&cache, feed()).unwrap();
        let reader = open_cache(&cache).unwrap();
        assert!(reader.search("public video", None, None, 10).unwrap().len() == 1);
        assert!(
            reader
                .search("private brand strategy", None, None, 10)
                .unwrap()
                .is_empty()
        );
        assert!(
            reader
                .search("never indexed", None, None, 10)
                .unwrap()
                .is_empty()
        );
        assert!(
            reader
                .search(&memory.content, None, None, 10)
                .unwrap()
                .is_empty()
        );
        assert_eq!(std::fs::read(&private).unwrap(), before);
        assert_eq!(
            store.load_workspace().unwrap().unwrap()["books"]["private"],
            "private brand strategy"
        );
        assert_eq!(store.partner_memory_list().unwrap(), vec![memory]);
        assert!(open_cache(&private).is_err());
    }
}
