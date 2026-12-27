#[cfg(any(feature = "network", test))]
use serde::Deserialize;
use serde::Serialize;
use std::num::NonZeroU32;

#[cfg(any(feature = "network", test))]
use crate::platform::LocalKey;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LicenseError {
    Invalid,
    DeviceLimit,
    Refunded,
    Offline,
    Storage,
    NotConfigured,
    Busy,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct LicenseStatus {
    pub unlocked: bool,
    pub copy_number: Option<NonZeroU32>,
}

pub struct VerifiedLicense(Option<NonZeroU32>);

impl VerifiedLicense {
    pub fn copy_number(&self) -> Option<NonZeroU32> {
        self.0
    }
}

#[cfg(any(feature = "network", test))]
#[derive(Deserialize)]
struct Verification {
    ok: bool,
    error: Option<String>,
    copy_number: Option<NonZeroU32>,
}

#[cfg(any(feature = "network", test))]
fn device_id(device_key: &LocalKey) -> String {
    blake3::Hasher::new_derive_key("Like Polling Pocket Bot activation device identifier v1")
        .update(&device_key[..])
        .finalize()
        .to_hex()
        .to_string()
}

#[cfg(any(feature = "network", test))]
fn verified_response(status: u16, body: &[u8]) -> Result<VerifiedLicense, LicenseError> {
    let verification: Verification =
        serde_json::from_slice(body).map_err(|_| LicenseError::Offline)?;
    match (status, verification.ok, verification.error.as_deref()) {
        (200, true, None) => Ok(VerifiedLicense(verification.copy_number)),
        (400, false, Some("invalid")) => Err(LicenseError::Invalid),
        (403, false, Some("refunded")) => Err(LicenseError::Refunded),
        (409, false, Some("device_limit")) => Err(LicenseError::DeviceLimit),
        (502, false, Some("offline")) => Err(LicenseError::Offline),
        (503, false, Some("not_configured")) => Err(LicenseError::NotConfigured),
        _ => Err(LicenseError::Offline),
    }
}

#[cfg(feature = "network")]
pub async fn activate(
    license_key: &str,
    device_key: &LocalKey,
    prepare: impl FnOnce() -> Result<(), LicenseError>,
    save: impl FnOnce(VerifiedLicense) -> Result<(), LicenseError>,
) -> Result<(), LicenseError> {
    activate_with(
        license_key,
        prepare,
        |key| verify_activation(key, device_key),
        save,
    )
    .await
}

#[cfg(any(feature = "network", test))]
async fn activate_with<
    'a,
    F: std::future::Future<Output = Result<VerifiedLicense, LicenseError>>,
>(
    license_key: &'a str,
    prepare: impl FnOnce() -> Result<(), LicenseError>,
    verify: impl FnOnce(&'a str) -> F,
    save: impl FnOnce(VerifiedLicense) -> Result<(), LicenseError>,
) -> Result<(), LicenseError> {
    let license_key = license_key.trim();
    if license_key.is_empty()
        || license_key.len() > 128
        || !license_key
            .bytes()
            .all(|byte| (b' '..=b'~').contains(&byte))
    {
        return Err(LicenseError::Invalid);
    }
    prepare()?;
    save(verify(license_key).await?)
}

#[cfg(feature = "network")]
async fn verify_activation(
    license_key: &str,
    device_key: &LocalKey,
) -> Result<VerifiedLicense, LicenseError> {
    const ACTIVATE_URL: &str = match option_env!("POCKET_BOT_ACTIVATE_URL") {
        Some(url) => url,
        None => "https://www.likepolling.com/api/v1/pocket-bot/activate",
    };
    let platform = match std::env::consts::OS {
        "windows" => "windows",
        "macos" => "macos",
        "android" => "android",
        _ => return Err(LicenseError::NotConfigured),
    };
    let url = url::Url::parse(ACTIVATE_URL.trim())
        .ok()
        .filter(|url| url.scheme() == "https" && url.host_str().is_some())
        .ok_or(LicenseError::NotConfigured)?;
    let client = reqwest::Client::builder()
        .tls_backend_preconfigured(crate::net::tls_config().map_err(|_| LicenseError::Offline)?)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .no_proxy()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|_| LicenseError::Offline)?;
    let body = serde_json::json!({
        "license_key": license_key,
        "edition": crate::persona::PersonaId::locked_edition(),
        "platform": platform,
        "device_id": device_id(device_key),
    });
    let mut response = client
        .post(url)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .header(reqwest::header::ACCEPT, "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|_| LicenseError::Offline)?;
    let status = response.status().as_u16();
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| LicenseError::Offline)? {
        if body.len() + chunk.len() > 4096 {
            return Err(LicenseError::Offline);
        }
        body.extend_from_slice(&chunk);
    }
    verified_response(status, &body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{brand_book::BrandStore, crypto::new_local_key};
    use std::{
        future::ready,
        pin::pin,
        task::{Context, Poll, Waker},
    };

    #[test]
    fn verifies_activation_response_and_status() {
        assert!(verified_response(200, br#"{"ok":true}"#).is_ok());
        assert_eq!(
            verified_response(200, br#"{"ok":true}"#)
                .unwrap()
                .copy_number(),
            None
        );
        assert_eq!(
            verified_response(200, br#"{"ok":true,"copy_number":42}"#)
                .unwrap()
                .copy_number(),
            NonZeroU32::new(42)
        );
        for (status, body, expected) in [
            (
                409,
                r#"{"ok":false,"error":"device_limit"}"#,
                LicenseError::DeviceLimit,
            ),
            (
                403,
                r#"{"ok":false,"error":"refunded"}"#,
                LicenseError::Refunded,
            ),
            (
                400,
                r#"{"ok":false,"error":"invalid"}"#,
                LicenseError::Invalid,
            ),
            (
                502,
                r#"{"ok":false,"error":"offline"}"#,
                LicenseError::Offline,
            ),
            (
                503,
                r#"{"ok":false,"error":"not_configured"}"#,
                LicenseError::NotConfigured,
            ),
            (409, r#"{"ok":true}"#, LicenseError::Offline),
            (200, "", LicenseError::Offline),
            (200, r#"{"ok":true,"copy_number":0}"#, LicenseError::Offline),
            (
                200,
                r#"{"ok":true,"copy_number":-1}"#,
                LicenseError::Offline,
            ),
        ] {
            assert_eq!(
                verified_response(status, body.as_bytes()).err(),
                Some(expected)
            );
        }
    }

    #[test]
    fn device_id_is_stable_for_the_same_os_credential() {
        let key = new_local_key().unwrap();
        let reloaded = key.clone();
        assert_eq!(device_id(&key).len(), 64);
        assert_eq!(device_id(&key), device_id(&reloaded));
        assert_ne!(device_id(&key), device_id(&new_local_key().unwrap()));
    }

    #[test]
    fn successful_activation_persists_offline_and_requires_the_original_os_key() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("brand-book.sqlite");
        let key = new_local_key().unwrap();
        let device_key = new_local_key().unwrap();
        let store = BrandStore::open(&path, &key).unwrap();
        assert!(!store.license_status(&device_key).unwrap().unlocked);
        let prepare = || {
            store
                .prepare_license_receipt(&device_key)
                .map_err(|_| LicenseError::Storage)
        };
        let save = |receipt| {
            store
                .save_license_receipt(receipt, &device_key)
                .map_err(|_| LicenseError::Storage)
        };
        let mut offline = pin!(activate_with(
            "test-key",
            prepare,
            |_| ready(Err(LicenseError::Offline)),
            save
        ));
        let cx = &mut Context::from_waker(Waker::noop());
        assert_eq!(
            offline.as_mut().poll(cx),
            Poll::Ready(Err(LicenseError::Offline))
        );
        assert!(!store.license_status(&device_key).unwrap().unlocked);
        let mut online = pin!(activate_with(
            " test-key ",
            prepare,
            |key| {
                assert_eq!(key, "test-key");
                ready(verified_response(200, br#"{"ok":true,"copy_number":42}"#))
            },
            save
        ));
        assert_eq!(online.as_mut().poll(cx), Poll::Ready(Ok(())));
        let reopened = BrandStore::open(&path, &key).unwrap();
        assert_eq!(
            reopened.license_status(&device_key).unwrap(),
            LicenseStatus {
                unlocked: true,
                copy_number: NonZeroU32::new(42)
            }
        );
        assert!(
            !reopened
                .license_status(&new_local_key().unwrap())
                .unwrap()
                .unlocked
        );
        assert!(BrandStore::open(&path, &new_local_key().unwrap()).is_err());
        let bytes = std::fs::read(path).unwrap();
        assert!(!bytes.starts_with(b"SQLite format 3"));
        assert!(
            !bytes
                .windows(b"test-key".len())
                .any(|window| window == b"test-key")
        );
    }

    #[test]
    fn unwritable_storage_stops_activation_before_verification() {
        let mut verified = false;
        let mut saved = false;
        {
            let mut activation = pin!(activate_with(
                "test-key",
                || Err(LicenseError::Storage),
                |_| {
                    verified = true;
                    ready(verified_response(200, br#"{"ok":true}"#))
                },
                |_| {
                    saved = true;
                    Ok(())
                }
            ));
            assert_eq!(
                activation
                    .as_mut()
                    .poll(&mut Context::from_waker(Waker::noop())),
                Poll::Ready(Err(LicenseError::Storage))
            );
        }
        assert!(!verified);
        assert!(!saved);
    }
}
