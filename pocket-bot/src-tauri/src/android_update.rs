use semver::Version;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct UpdateInfo {
    edition: String,
    platform: String,
    pub version: String,
    pub apk_url: Option<String>,
    pub sha256: Option<String>,
    pub notes: Option<String>,
}

pub fn feed_url(edition: &str) -> String {
    format!("https://www.likepolling.com/releases/pocket-bot/{edition}/version.json")
}

pub fn available(
    status: u16,
    bytes: &[u8],
    edition: &str,
    installed: &Version,
) -> Option<UpdateInfo> {
    if status != 200 || bytes.len() > 32 * 1024 {
        return None;
    }
    let feed: UpdateInfo = serde_json::from_slice(bytes).ok()?;
    if feed.edition != edition
        || feed.platform != "android-arm64"
        || Version::parse(&feed.version)
            .ok()?
            .cmp_precedence(installed)
            .is_le()
        || feed
            .sha256
            .as_ref()
            .is_some_and(|sha| sha.len() != 64 || !sha.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        return None;
    }
    let root = "https://github.com/lucaspaiva-glitch/likepolling/releases/download/";
    let (tag, file) = feed
        .apk_url
        .as_deref()?
        .strip_prefix(root)?
        .split_once('/')?;
    if !tag.strip_prefix("pocket-bot-v").is_some_and(|version| {
        version == feed.version || version.replace("%2B", "+") == feed.version
    }) || !file.starts_with(&format!("pocket-bot-{edition}-"))
        || !file.ends_with(".apk")
        || !file
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    {
        return None;
    }
    Some(feed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_vec};

    #[test]
    fn checks_the_release_feed_for_a_newer_matching_apk() {
        assert_eq!(
            feed_url("alan"),
            "https://www.likepolling.com/releases/pocket-bot/alan/version.json"
        );
        let installed = Version::parse("0.1.0").unwrap();
        let feed = json!({
            "edition": "alan", "platform": "android-arm64", "version": "0.2.0",
            "apk_url": "https://github.com/lucaspaiva-glitch/likepolling/releases/download/pocket-bot-v0.2.0/pocket-bot-alan-android.apk",
            "notes": "New room", "sha256": "a".repeat(64)
        });
        let result = available(200, &to_vec(&feed).unwrap(), "alan", &installed).unwrap();
        assert_eq!(result.version, "0.2.0");
        assert_eq!(result.notes.as_deref(), Some("New room"));
        assert_eq!(result.sha256.unwrap(), "a".repeat(64));
        assert!(available(404, &to_vec(&feed).unwrap(), "alan", &installed).is_none());
        assert!(available(200, b"not json", "alan", &installed).is_none());
        for (key, value) in [
            ("edition", json!("carlos")),
            ("version", json!("0.1.0+build")),
            ("sha256", json!("bad")),
            ("apk_url", json!(null)),
            (
                "apk_url",
                json!(
                    "https://github.com/elsewhere/other/releases/download/pocket-bot-v0.2.0/pocket-bot-alan-android.apk"
                ),
            ),
            (
                "apk_url",
                json!(
                    "https://github.com/lucaspaiva-glitch/likepolling/releases/download/pocket-bot-v0.2.0/pocket-bot-carlos-android.apk"
                ),
            ),
        ] {
            let mut invalid = feed.clone();
            invalid[key] = value;
            assert!(
                available(200, &to_vec(&invalid).unwrap(), "alan", &installed).is_none(),
                "{key}"
            );
        }
    }
}
