#[cfg(any(feature = "network", test))]
use serde::Deserialize;
use serde::Serialize;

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

pub struct VerifiedLicense(());

#[cfg(any(feature = "network", test))]
#[derive(Deserialize)]
struct Verification {
    success: bool,
    uses: Option<u64>,
    purchase: Option<Purchase>,
}

#[cfg(any(feature = "network", test))]
#[derive(Deserialize)]
struct Purchase {
    #[serde(default)]
    refunded: bool,
    #[serde(default)]
    chargebacked: bool,
    #[serde(default)]
    disputed: bool,
}

#[cfg(any(feature = "network", test))]
fn verified_response(body: &[u8]) -> Result<VerifiedLicense, LicenseError> {
    let verification: Verification =
        serde_json::from_slice(body).map_err(|_| LicenseError::Offline)?;
    if !verification.success {
        return Err(LicenseError::Invalid);
    }
    let purchase = verification.purchase.ok_or(LicenseError::Invalid)?;
    if purchase.refunded || purchase.chargebacked || purchase.disputed {
        return Err(LicenseError::Refunded);
    }
    match verification.uses {
        Some(0..=2) => Ok(VerifiedLicense(())),
        Some(3..) => Err(LicenseError::DeviceLimit),
        _ => Err(LicenseError::Offline),
    }
}

#[cfg(feature = "network")]
pub async fn activate(
    license_key: &str,
    prepare: impl FnOnce() -> Result<(), LicenseError>,
    save: impl FnOnce(VerifiedLicense) -> Result<(), LicenseError>,
) -> Result<(), LicenseError> {
    activate_with(license_key, prepare, verify_gumroad, save).await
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
    if license_key.is_empty() || license_key.len() > 128 || !license_key.is_ascii() {
        return Err(LicenseError::Invalid);
    }
    prepare()?;
    save(verify(license_key).await?)
}

#[cfg(feature = "network")]
async fn verify_gumroad(license_key: &str) -> Result<VerifiedLicense, LicenseError> {
    const PLACEHOLDER: &str = "pocket-bot-gumroad-product-id";
    const ID: &str = match option_env!("POCKET_BOT_GUMROAD_PRODUCT_ID") {
        Some(id) => id,
        None => PLACEHOLDER,
    };
    let id = ID.trim();
    if id.is_empty() || id == PLACEHOLDER {
        return Err(LicenseError::NotConfigured);
    }
    let client = reqwest::Client::builder()
        .tls_backend_preconfigured(crate::net::tls_config().map_err(|_| LicenseError::Offline)?)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .no_proxy()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|_| LicenseError::Offline)?;
    let form: String = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("product_id", id)
        .append_pair("license_key", license_key)
        .append_pair("increment_uses_count", "true")
        .finish();
    let mut response = client
        .post("https://api.gumroad.com/v2/licenses/verify")
        .header(
            reqwest::header::CONTENT_TYPE,
            "application/x-www-form-urlencoded",
        )
        .header(reqwest::header::ACCEPT, "application/json")
        .body(form)
        .send()
        .await
        .map_err(|_| LicenseError::Offline)?;
    let status = response.status();
    if !status.is_success() && !matches!(status.as_u16(), 400 | 404) {
        return Err(LicenseError::Offline);
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| LicenseError::Offline)? {
        if body.len() + chunk.len() > 512 * 1024 {
            return Err(LicenseError::Offline);
        }
        body.extend_from_slice(&chunk);
    }
    let result = verified_response(&body);
    if status.is_success() || matches!(result, Err(LicenseError::Invalid)) {
        result
    } else {
        Err(LicenseError::Offline)
    }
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
    fn verifies_gumroad_uses_and_purchase_state() {
        for uses in [1, 2] {
            let body =
                format!(r#"{{"success":true,"uses":{uses},"purchase":{{"refunded":false}}}}"#);
            assert!(verified_response(body.as_bytes()).is_ok());
        }
        for (body, expected) in [
            (
                r#"{"success":true,"uses":3,"purchase":{}}"#,
                LicenseError::DeviceLimit,
            ),
            (
                r#"{"success":true,"uses":1,"purchase":{"refunded":true}}"#,
                LicenseError::Refunded,
            ),
            (
                r#"{"success":true,"uses":1,"purchase":{"chargebacked":true}}"#,
                LicenseError::Refunded,
            ),
            (
                r#"{"success":true,"uses":1,"purchase":{"disputed":true}}"#,
                LicenseError::Refunded,
            ),
            (r#"{"success":false}"#, LicenseError::Invalid),
            (r#"{"success":true,"purchase":{}}"#, LicenseError::Offline),
            (r#"{"success":true,"uses":1}"#, LicenseError::Invalid),
            ("", LicenseError::Offline),
        ] {
            assert_eq!(verified_response(body.as_bytes()).err(), Some(expected));
        }
    }

    #[test]
    fn successful_activation_persists_offline_and_requires_the_original_os_key() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("brand-book.sqlite");
        let key = new_local_key().unwrap();
        let device_key = new_local_key().unwrap();
        let store = BrandStore::open(&path, &key).unwrap();
        assert!(!store.has_license_receipt(&device_key).unwrap());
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
        assert!(!store.has_license_receipt(&device_key).unwrap());
        let mut online = pin!(activate_with(
            " test-key ",
            prepare,
            |key| {
                assert_eq!(key, "test-key");
                ready(verified_response(
                    br#"{"success":true,"uses":1,"purchase":{}}"#,
                ))
            },
            save
        ));
        assert_eq!(online.as_mut().poll(cx), Poll::Ready(Ok(())));
        let reopened = BrandStore::open(&path, &key).unwrap();
        assert!(reopened.has_license_receipt(&device_key).unwrap());
        assert!(
            !reopened
                .has_license_receipt(&new_local_key().unwrap())
                .unwrap()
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
                    ready(verified_response(
                        br#"{"success":true,"uses":1,"purchase":{}}"#,
                    ))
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
