use aes_gcm::{
    Aes256Gcm, KeyInit,
    aead::{Aead, Payload},
};
use argon2::{Algorithm, Argon2, Params, Version};
use hpke::{
    Deserializable, Kem, OpModeR, OpModeS, Serializable, aead::AesGcm256, kdf::HkdfSha256,
    kem::XWing,
};
use thiserror::Error;
use zeroize::Zeroizing;

use crate::platform::LocalKey;

const ENVELOPE_V1: &[u8] = b"PBP\x01";
const EXPORT_INFO: &[u8] = b"Pocket Bot portable pack v1";
const BLOB_V1: &[u8] = b"PBB\x01";

#[derive(Debug, Error)]
pub enum CryptoError {
    #[error("secure randomness unavailable")]
    Random,
    #[error("key derivation failed")]
    Derivation,
    #[error("invalid or unsupported encrypted format")]
    Format,
    #[error("encryption or authentication failed")]
    Authentication,
}

pub fn new_local_key() -> Result<LocalKey, CryptoError> {
    let mut key = Zeroizing::new([0; 32]);
    getrandom::fill(&mut *key).map_err(|_| CryptoError::Random)?;
    Ok(key)
}

pub fn new_kdf_salt() -> Result<[u8; 16], CryptoError> {
    let mut salt = [0; 16];
    getrandom::fill(&mut salt).map_err(|_| CryptoError::Random)?;
    Ok(salt)
}

pub fn derive_key(passphrase: &[u8], salt: &[u8; 16]) -> Result<LocalKey, CryptoError> {
    let params = Params::new(65_536, 3, 1, Some(32)).map_err(|_| CryptoError::Derivation)?;
    let mut key = Zeroizing::new([0; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(passphrase, salt, &mut *key)
        .map_err(|_| CryptoError::Derivation)?;
    Ok(key)
}

pub fn encrypt_blob(
    key: &LocalKey,
    plaintext: &[u8],
    context: &[u8],
) -> Result<Vec<u8>, CryptoError> {
    let cipher = Aes256Gcm::new_from_slice(&key[..]).map_err(|_| CryptoError::Format)?;
    let mut nonce = [0; 12];
    getrandom::fill(&mut nonce).map_err(|_| CryptoError::Random)?;
    let mut result = BLOB_V1.to_vec();
    result.extend(nonce);
    result.extend(
        cipher
            .encrypt(
                &nonce.into(),
                Payload {
                    msg: plaintext,
                    aad: context,
                },
            )
            .map_err(|_| CryptoError::Authentication)?,
    );
    Ok(result)
}

pub fn decrypt_blob(
    key: &LocalKey,
    blob: &[u8],
    context: &[u8],
) -> Result<Zeroizing<Vec<u8>>, CryptoError> {
    let data = blob.strip_prefix(BLOB_V1).ok_or(CryptoError::Format)?;
    let (nonce, ciphertext) = data.split_first_chunk::<12>().ok_or(CryptoError::Format)?;
    let cipher = Aes256Gcm::new_from_slice(&key[..]).map_err(|_| CryptoError::Format)?;
    cipher
        .decrypt(
            nonce.into(),
            Payload {
                msg: ciphertext,
                aad: context,
            },
        )
        .map(Zeroizing::new)
        .map_err(|_| CryptoError::Authentication)
}

pub struct ExportSecretKey(<XWing as Kem>::PrivateKey);
pub struct ExportPublicKey(<XWing as Kem>::PublicKey);

impl ExportPublicKey {
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, CryptoError> {
        <XWing as Kem>::PublicKey::from_bytes(bytes)
            .map(Self)
            .map_err(|_| CryptoError::Format)
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        self.0.to_bytes().to_vec()
    }
}

impl ExportSecretKey {
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, CryptoError> {
        <XWing as Kem>::PrivateKey::from_bytes(bytes)
            .map(Self)
            .map_err(|_| CryptoError::Format)
    }

    pub fn to_bytes(&self) -> Zeroizing<Vec<u8>> {
        let serialized = Zeroizing::new(self.0.to_bytes());
        Zeroizing::new(serialized.to_vec())
    }
}

pub fn generate_export_keys() -> Result<(ExportSecretKey, ExportPublicKey), CryptoError> {
    let seed = new_local_key()?;
    let (secret, public) = XWing::derive_keypair(&seed[..]);
    Ok((ExportSecretKey(secret), ExportPublicKey(public)))
}

/// PBP v1: magic/version, fixed-width HPKE encapsulation, then HPKE ciphertext and tag.
pub fn wrap_export_envelope(
    recipient: &ExportPublicKey,
    plaintext: &[u8],
) -> Result<Vec<u8>, CryptoError> {
    let (enc, ciphertext) = hpke::single_shot_seal::<AesGcm256, HkdfSha256, XWing>(
        &OpModeS::Base,
        &recipient.0,
        EXPORT_INFO,
        plaintext,
        ENVELOPE_V1,
    )
    .map_err(|_| CryptoError::Authentication)?;
    let mut envelope = ENVELOPE_V1.to_vec();
    envelope.extend_from_slice(&enc.to_bytes());
    envelope.extend(ciphertext);
    Ok(envelope)
}

pub fn unwrap_export_envelope(
    recipient: &ExportSecretKey,
    envelope: &[u8],
) -> Result<Zeroizing<Vec<u8>>, CryptoError> {
    let data = envelope
        .strip_prefix(ENVELOPE_V1)
        .ok_or(CryptoError::Format)?;
    let (enc, ciphertext) = data
        .split_at_checked(<XWing as Kem>::EncappedKey::size())
        .ok_or(CryptoError::Format)?;
    let enc = <XWing as Kem>::EncappedKey::from_bytes(enc).map_err(|_| CryptoError::Format)?;
    hpke::single_shot_open::<AesGcm256, HkdfSha256, XWing>(
        &OpModeR::Base,
        &recipient.0,
        &enc,
        EXPORT_INFO,
        ciphertext,
        ENVELOPE_V1,
    )
    .map(Zeroizing::new)
    .map_err(|_| CryptoError::Authentication)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypts_blobs_and_authenticates_context() {
        let salt = new_kdf_salt().unwrap();
        let key = derive_key(b"test phrase", &salt).unwrap();
        assert_eq!(*key, *derive_key(b"test phrase", &salt).unwrap());
        let blob = encrypt_blob(&key, b"", b"brand").unwrap();
        assert!(decrypt_blob(&key, &blob, b"brand").unwrap().is_empty());
        assert!(decrypt_blob(&key, &blob, b"wrong").is_err());
        assert!(decrypt_blob(&key, b"", b"brand").is_err());
    }

    #[test]
    fn hybrid_envelope_survives_serialization_and_rejects_tampering() {
        let (secret, public) = generate_export_keys().unwrap();
        let public = ExportPublicKey::from_bytes(&public.to_bytes()).unwrap();
        let secret = ExportSecretKey::from_bytes(&secret.to_bytes()).unwrap();
        let plaintext = b"portable brand book";
        let mut wrapped = wrap_export_envelope(&public, plaintext).unwrap();
        assert_eq!(
            &**unwrap_export_envelope(&secret, &wrapped).unwrap(),
            plaintext
        );
        let (wrong_key, _) = generate_export_keys().unwrap();
        assert!(unwrap_export_envelope(&wrong_key, &wrapped).is_err());
        *wrapped.last_mut().unwrap() ^= 1;
        assert!(unwrap_export_envelope(&secret, &wrapped).is_err());
        assert!(unwrap_export_envelope(&secret, b"PBP\x01").is_err());
        assert!(unwrap_export_envelope(&secret, b"PBP\x02").is_err());
        let empty = wrap_export_envelope(&public, b"").unwrap();
        assert!(unwrap_export_envelope(&secret, &empty).unwrap().is_empty());
    }
}
