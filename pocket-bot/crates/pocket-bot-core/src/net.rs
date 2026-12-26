use thiserror::Error;
use url::Url;

pub const API_ORIGIN: &str = "https://www.likepolling.com";

#[derive(Debug, Error)]
pub enum ApiError {
    #[error("Only a relative Like Polling /api/v1 endpoint is allowed")]
    DisallowedEndpoint,
    #[cfg(feature = "network")]
    #[error("TLS configuration failed: {0}")]
    Tls(#[from] rustls::Error),
    #[cfg(feature = "network")]
    #[error("Like Polling request failed: {0}")]
    Request(#[from] reqwest::Error),
    #[cfg(feature = "network")]
    #[error("The live response is too large.")]
    ResponseTooLarge,
}

pub fn api_url(endpoint: &str) -> Result<Url, ApiError> {
    let path = endpoint.split_once('?').map_or(endpoint, |(path, _)| path);
    let allowed = path.strip_prefix("/api/v1/").is_some_and(|tail| {
        tail.split('/').all(|segment| {
            !segment.is_empty()
                && segment
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        })
    });
    if !allowed || endpoint.contains(['#', '\\']) || endpoint.chars().any(char::is_control) {
        return Err(ApiError::DisallowedEndpoint);
    }
    Url::parse(&format!("{API_ORIGIN}{endpoint}")).map_err(|_| ApiError::DisallowedEndpoint)
}

#[cfg(feature = "network")]
pub struct BrainApiClient(reqwest::Client);

#[cfg(feature = "network")]
pub(crate) fn tls_config() -> Result<rustls::ClientConfig, ApiError> {
    use rustls::crypto::aws_lc_rs::{default_provider, kx_group::X25519MLKEM768};
    use std::sync::Arc;

    let mut provider = default_provider();
    provider.kx_groups = vec![X25519MLKEM768];
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    Ok(
        rustls::ClientConfig::builder_with_provider(Arc::new(provider))
            .with_protocol_versions(&[&rustls::version::TLS13])?
            .with_root_certificates(roots)
            .with_no_client_auth(),
    )
}

#[cfg(feature = "network")]
impl BrainApiClient {
    pub fn new() -> Result<Self, ApiError> {
        Ok(Self(
            reqwest::Client::builder()
                .tls_backend_preconfigured(tls_config()?)
                .redirect(reqwest::redirect::Policy::none())
                .no_proxy()
                .timeout(std::time::Duration::from_secs(15))
                .build()?,
        ))
    }

    pub async fn get(&self, endpoint: &str) -> Result<reqwest::Response, ApiError> {
        let response = self
            .0
            .get(api_url(endpoint)?)
            .send()
            .await?
            .error_for_status()?;
        Ok(response)
    }

    pub async fn get_bytes(&self, endpoint: &str) -> Result<Vec<u8>, ApiError> {
        let mut response = self.get(endpoint).await?;
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await? {
            if body.len() + chunk.len() > 2 * 1024 * 1024 {
                return Err(ApiError::ResponseTooLarge);
            }
            body.extend_from_slice(&chunk);
        }
        Ok(body)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restricts_requests_to_fixed_versioned_api_and_rejects_metrics() {
        assert_eq!(
            api_url("/api/v1/trending?country=BR").unwrap().as_str(),
            "https://www.likepolling.com/api/v1/trending?country=BR"
        );
        for path in [
            "",
            "/api/v1/",
            "/api/metrics",
            "/api/metrics?lane=youtube",
            "/api/v1/../metrics",
            "/api/v1/%2e%2e/metrics",
            "/api/v1/%2fmetrics",
            "/api/v1/\\..\\metrics",
            "//example.org/api/v1/rankings",
            "/api/v1/rankings#fragment",
            "https://www.likepolling.com/api/v1/rankings",
            "/api/v1/rankings\n",
        ] {
            assert!(
                matches!(api_url(path), Err(ApiError::DisallowedEndpoint)),
                "{path}"
            );
        }
    }

    #[cfg(feature = "network")]
    #[test]
    fn configures_a_hybrid_only_provider() {
        let config = tls_config().unwrap();
        let groups = &config.crypto_provider().kx_groups;
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].name(), rustls::NamedGroup::X25519MLKEM768);
        assert!(BrainApiClient::new().is_ok());
    }
}
