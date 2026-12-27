#[cfg(desktop)]
mod desktop {
    use base64::{Engine, engine::general_purpose::STANDARD};
    use minisign_verify::{PublicKey, Signature};
    use pocket_bot_bridge::Bridge;
    use pocket_bot_core::persona::PersonaId;
    use reqwest::{Client, Url};
    use semver::Version;
    use serde::Serialize;
    use serde_json::Value;
    use std::{cmp::Ordering, sync::Mutex, time::Duration};
    use tauri::{AppHandle, Emitter, Manager};
    use tauri_plugin_updater::{Update, UpdaterExt};

    #[derive(Default)]
    pub struct PendingUpdate(Mutex<Option<Update>>);

    #[derive(Serialize)]
    pub struct UpdateInfo {
        version: String,
        notes: Option<String>,
        pub_date: Option<String>,
    }

    #[derive(Clone, Serialize)]
    struct UpdateProgress {
        downloaded: u64,
        total: Option<u64>,
        percent: Option<u64>,
    }

    fn resolve_endpoint(env_override: Option<&str>, configured: Option<&str>) -> Option<Url> {
        let url = Url::parse(
            env_override
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .or(configured)?,
        )
        .ok()?;
        (url.scheme() == "https").then_some(url)
    }

    fn is_newer_version(current: &str, candidate: &str) -> bool {
        let parse = |version: &str| Version::parse(version.strip_prefix('v').unwrap_or(version));
        matches!((parse(current), parse(candidate)), (Ok(current), Ok(candidate))
            if candidate.cmp_precedence(&current) == Ordering::Greater)
    }

    fn decode(value: &str) -> Option<String> {
        String::from_utf8(STANDARD.decode(value.trim()).ok()?).ok()
    }

    fn verify_signature(key: &PublicKey, bytes: &[u8], signature: &str) -> Option<()> {
        let signature = Signature::decode(&decode(signature)?).ok()?;
        key.verify(bytes, &signature, true).ok()
    }

    fn parse_signed_manifest(key: &PublicKey, bytes: &[u8], signature: &str) -> Option<Value> {
        verify_signature(key, bytes, signature)?;
        serde_json::from_slice(bytes).ok()
    }

    fn matches_edition(release: &Value, edition: PersonaId) -> bool {
        release["edition"].as_str() == Some(edition.as_str())
    }

    async fn fetch(client: &Client, url: Url, limit: usize) -> Option<Vec<u8>> {
        let mut response = client.get(url).send().await.ok()?.error_for_status().ok()?;
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.ok()? {
            if chunk.len() > limit - bytes.len() {
                return None;
            }
            bytes.extend_from_slice(&chunk);
        }
        Some(bytes)
    }

    async fn check(app: &AppHandle) -> Option<Update> {
        app.state::<Bridge>().require_license().ok()?;
        let config = app.config().plugins.0.get("updater")?;
        let key = PublicKey::decode(&decode(config["pubkey"].as_str()?)?).ok()?;
        let env = std::env::var("POCKET_BOT_UPDATER_ENDPOINT").ok();
        let endpoint = resolve_endpoint(env.as_deref(), config["endpoints"][0].as_str())?;
        let mut signature_url = endpoint.clone();
        signature_url.set_path(&format!("{}.sig", endpoint.path()));
        let client = Client::builder()
            .https_only(true)
            .timeout(Duration::from_secs(8))
            .build()
            .ok()?;
        let manifest = fetch(&client, endpoint, 256 * 1024).await?;
        let signature = fetch(&client, signature_url, 16 * 1024).await?;
        let release =
            parse_signed_manifest(&key, &manifest, std::str::from_utf8(&signature).ok()?)?;
        if !matches_edition(&release, PersonaId::locked_edition()) {
            return None;
        }
        let mut update = app
            .updater_builder()
            .version_comparator(|current, release| {
                is_newer_version(&current.to_string(), &release.version.to_string())
            })
            .build()
            .ok()?
            .restore_update(release)
            .ok()??;
        if update.download_url.scheme() != "https"
            || Signature::decode(&decode(&update.signature)?).is_err()
        {
            return None;
        }
        update.timeout = Some(Duration::from_secs(300));
        Some(update)
    }

    pub async fn updater_check(app: AppHandle) -> Option<UpdateInfo> {
        let update = check(&app).await?;
        let info = UpdateInfo {
            version: update.version.clone(),
            notes: update.body.clone(),
            pub_date: update.raw_json["pub_date"].as_str().map(str::to_owned),
        };
        *app.state::<PendingUpdate>().0.lock().ok()? = Some(update);
        Some(info)
    }

    pub async fn updater_install(app: AppHandle) -> Result<(), String> {
        let failure = || "Update unavailable.".to_owned();
        app.state::<Bridge>()
            .require_license()
            .map_err(|_| failure())?;
        let update = app
            .state::<PendingUpdate>()
            .0
            .lock()
            .map_err(|_| failure())?
            .take()
            .ok_or_else(failure)?;
        let mut downloaded = 0_u64;
        let mut last_percent = Some(0);
        update
            .download_and_install(
                |chunk, total| {
                    downloaded += chunk as u64;
                    let percent = total
                        .filter(|&size| size != 0)
                        .map(|size| (downloaded.saturating_mul(100) / size).min(100));
                    if percent == last_percent {
                        return;
                    }
                    last_percent = percent;
                    let _ = app.emit_to(
                        "main",
                        "pocket-bot-update-progress",
                        UpdateProgress {
                            downloaded,
                            total,
                            percent,
                        },
                    );
                },
                || {},
            )
            .await
            .map_err(|_| failure())?;
        // On Windows Tauri exits after starting NSIS, which relaunches after installation.
        #[cfg(not(target_os = "windows"))]
        app.restart();
        #[cfg(target_os = "windows")]
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use tauri_plugin_updater::RemoteRelease;

        #[test]
        fn manifest_requires_platform_url_and_signature() {
            let manifest = serde_json::json!({
                "version": "v0.2.0",
                "platforms": {"windows-x86_64-nsis": {
                    "url": "https://example.com/setup.exe", "signature": "signature"
                }}
            });
            let target = "windows-x86_64-nsis";
            let release: RemoteRelease = serde_json::from_value(manifest.clone()).unwrap();
            assert_eq!(release.download_url(target).unwrap().path(), "/setup.exe");
            assert_eq!(release.signature(target).unwrap(), "signature");
            assert!(release.signature("linux-x86_64").is_err());
            let mut unsigned = manifest;
            unsigned["platforms"][target]["signature"] = Value::Null;
            assert!(serde_json::from_value::<RemoteRelease>(unsigned).is_err());
            assert!(serde_json::from_str::<RemoteRelease>("{").is_err());
        }

        #[test]
        fn detached_signature_rejects_missing_tampered_or_non_json_metadata() {
            // Public test vector from minisign-verify; the signed bytes are exactly `test`.
            let key = PublicKey::decode("untrusted comment: minisign public key E7620F1842B4E81F\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3").unwrap();
            let signature = STANDARD.encode(concat!(
                "untrusted comment: signature from minisign secret key\n",
                "RUQf6LRCGA9i559r3g7V1qNyJDApGip8MfqcadIgT9CuhV3EMhHoN1mGTkUidF/z7SrlQgXdy8ofjb7bNJJylDOocrCo8KLzZwo=\n",
                "trusted comment: timestamp:1633700835\tfile:test\tprehashed\n",
                "wLMDjy9FLAuxZ3q4NlEvkgtyhrr0gtTu6KC4KBJdITbbOeAi1zBIYo0v4iTgt8jJpIidRJnp94ABQkJAgAooBQ==",
            ));
            assert!(verify_signature(&key, b"test", &signature).is_some());
            assert!(parse_signed_manifest(&key, b"test", &signature).is_none());
            assert!(parse_signed_manifest(&key, b"{}", &signature).is_none());
            assert!(parse_signed_manifest(&key, b"{}", "").is_none());
        }

        #[test]
        fn compares_semver_precedence_without_downgrades() {
            assert!(is_newer_version("0.9.0", "v0.10.0"));
            assert!(is_newer_version("1.0.0-rc.2", "1.0.0"));
            assert!(!is_newer_version("1.0.0", "1.0.0-rc.2"));
            assert!(!is_newer_version("1.0.0", "1.0.0+other"));
            assert!(!is_newer_version("1.0.0", "invalid"));
            assert!(!is_newer_version("invalid", "1.0.0"));
        }

        #[test]
        fn endpoint_override_preserves_https() {
            let config = Some("https://example.org/latest.json");
            assert!(resolve_endpoint(None, None).is_none());
            assert_eq!(
                resolve_endpoint(Some(" "), config).unwrap().host_str(),
                Some("example.org")
            );
            assert_eq!(
                resolve_endpoint(Some(" https://example.net/latest.json "), config)
                    .unwrap()
                    .host_str(),
                Some("example.net"),
            );
            assert!(resolve_endpoint(Some("http://localhost/latest.json"), config).is_none());
            assert!(resolve_endpoint(Some("invalid"), config).is_none());
        }

        #[test]
        fn update_manifest_must_name_the_locked_edition() {
            let edition = PersonaId::locked_edition();
            for candidate in PersonaId::all() {
                let manifest = serde_json::json!({"edition": candidate.as_str()});
                assert_eq!(matches_edition(&manifest, edition), candidate == edition);
            }
            assert!(!matches_edition(&serde_json::json!({}), edition));
            assert!(!matches_edition(
                &serde_json::json!({"edition": 1}),
                edition
            ));
        }
    }
}

#[cfg(target_os = "android")]
mod android {
    pub use crate::android_update::UpdateInfo;
    use crate::{
        android::AndroidHost,
        android_update::{available, feed_url},
    };
    use pocket_bot_core::persona::PersonaId;
    use std::{
        sync::{Arc, Mutex},
        time::Duration,
    };
    use tauri::{AppHandle, Manager};

    #[derive(Default)]
    pub struct PendingUpdate(Mutex<Option<UpdateInfo>>);

    pub async fn check(app: AppHandle) -> Option<UpdateInfo> {
        let pending = app.state::<PendingUpdate>();
        *pending.0.lock().ok()? = None;
        let edition = PersonaId::locked_edition().as_str();
        let roots: rustls::RootCertStore = webpki_roots::TLS_SERVER_ROOTS.iter().cloned().collect();
        let tls = rustls::ClientConfig::builder_with_provider(Arc::new(
            rustls::crypto::aws_lc_rs::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .ok()?
        .with_root_certificates(roots)
        .with_no_client_auth();
        let client = reqwest::Client::builder()
            .tls_backend_preconfigured(tls)
            .https_only(true)
            .timeout(Duration::from_secs(10))
            .build()
            .ok()?;
        let mut response = client.get(feed_url(edition)).send().await.ok()?;
        let status = response.status().as_u16();
        if status != 200 {
            return None;
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.ok()? {
            if bytes.len() + chunk.len() > 32 * 1024 {
                return None;
            }
            bytes.extend_from_slice(&chunk);
        }
        let update = available(status, &bytes, edition, &app.package_info().version)?;
        *pending.0.lock().ok()? = Some(update.clone());
        Some(update)
    }

    pub async fn install(app: AppHandle) -> Result<(), String> {
        let url = app
            .state::<PendingUpdate>()
            .0
            .lock()
            .map_err(|_| "Android update is unavailable")?
            .take()
            .and_then(|update| update.apk_url)
            .ok_or("No APK update is ready")?;
        app.state::<AndroidHost>().open_apk(&url).await
    }
}

#[tauri::command]
pub async fn updater_check(app: tauri::AppHandle) -> Result<Option<UpdateInfo>, String> {
    #[cfg(desktop)]
    return Ok(desktop::updater_check(app).await);
    #[cfg(target_os = "android")]
    return Ok(android::check(app).await);
    #[cfg(all(mobile, not(target_os = "android")))]
    {
        let _ = app;
        Ok(None)
    }
}

#[tauri::command]
pub async fn updater_install(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    return desktop::updater_install(app).await;
    #[cfg(target_os = "android")]
    return android::install(app).await;
    #[cfg(all(mobile, not(target_os = "android")))]
    {
        let _ = app;
        Ok(())
    }
}

#[cfg(target_os = "android")]
pub use android::{PendingUpdate, UpdateInfo};
#[cfg(desktop)]
pub use desktop::{PendingUpdate, UpdateInfo};
#[cfg(all(mobile, not(target_os = "android")))]
type UpdateInfo = ();
