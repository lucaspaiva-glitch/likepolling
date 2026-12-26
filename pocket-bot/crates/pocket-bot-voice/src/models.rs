use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use reqwest::{StatusCode, blocking::Client, header::RANGE};
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ModelSpec {
    pub name: String,
    pub url: String,
    pub sha256: String,
    pub size: u64,
}

/// Pinned revision of https://huggingface.co/ggerganov/whisper.cpp
const REPOSITORY: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1";
/// Computers that report less memory than this use the smaller model.
const SMALL_MODEL_MEMORY: u64 = 6 * 1024 * 1024 * 1024;

pub fn model_for_memory(total_bytes: u64) -> ModelSpec {
    let (name, sha256, size) = if total_bytes >= SMALL_MODEL_MEMORY {
        (
            "ggml-small.bin",
            "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
            487_601_967,
        )
    } else {
        (
            "ggml-base.bin",
            "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
            147_951_465,
        )
    };
    ModelSpec {
        name: name.into(),
        url: format!("{REPOSITORY}/{name}"),
        sha256: sha256.into(),
        size,
    }
}

pub fn default_model() -> ModelSpec {
    // Unknown memory counts as low memory.
    let total = sysinfo::System::new().map_or(0, |mut system| {
        system.refresh_memory();
        system.total_memory()
    });
    model_for_memory(total)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DownloadError {
    Offline,
    Failed,
    Checksum,
    Disk,
    Canceled,
}

impl DownloadError {
    pub fn code(self) -> &'static str {
        match self {
            Self::Offline => "offline",
            Self::Failed => "download",
            Self::Checksum => "checksum",
            Self::Disk => "disk",
            Self::Canceled => "canceled",
        }
    }
}

pub fn installed(dir: &Path, spec: &ModelSpec) -> bool {
    fs::metadata(dir.join(&spec.name)).is_ok_and(|meta| meta.len() == spec.size)
}

pub fn verify(path: &Path, spec: &ModelSpec) -> bool {
    let hash = || -> io::Result<String> {
        let mut file = File::open(path)?;
        let mut hasher = Sha256::new();
        let mut buffer = vec![0; 1 << 20];
        loop {
            match file.read(&mut buffer)? {
                0 => break,
                read => hasher.update(&buffer[..read]),
            }
        }
        Ok(hasher
            .finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect())
    };
    hash().is_ok_and(|hash| hash == spec.sha256)
}

fn client(https_only: bool) -> Result<Client, DownloadError> {
    let roots = rustls::RootCertStore {
        roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
    };
    let tls = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::aws_lc_rs::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .map_err(|_| DownloadError::Failed)?
    .with_root_certificates(roots)
    .with_no_client_auth();
    Client::builder()
        .tls_backend_preconfigured(tls)
        .https_only(https_only)
        .connect_timeout(Duration::from_secs(20))
        // Applies to each read, so it ends stalls without limiting the whole download.
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|_| DownloadError::Failed)
}

fn disk(_: io::Error) -> DownloadError {
    DownloadError::Disk
}

/// Downloads into a `.part` file, resuming an earlier attempt, and only gives the
/// model its real name after the checksum matches.
pub fn download(
    dir: &Path,
    spec: &ModelSpec,
    cancel: &AtomicBool,
    mut progress: impl FnMut(u64),
) -> Result<PathBuf, DownloadError> {
    fs::create_dir_all(dir).map_err(disk)?;
    let target = dir.join(&spec.name);
    if installed(dir, spec) && verify(&target, spec) {
        progress(spec.size);
        return Ok(target);
    }
    let part = dir.join(format!("{}.part", spec.name));
    let mut have = fs::metadata(&part).map_or(0, |meta| meta.len());
    if have > spec.size {
        have = 0;
    }
    if have < spec.size {
        let mut request = client(spec.url.starts_with("https:"))?.get(&spec.url);
        if have > 0 {
            request = request.header(RANGE, format!("bytes={have}-"));
        }
        let mut response = request.send().map_err(|err| {
            if err.is_connect() || err.is_timeout() {
                DownloadError::Offline
            } else {
                DownloadError::Failed
            }
        })?;
        match response.status() {
            StatusCode::PARTIAL_CONTENT => {}
            StatusCode::OK => have = 0,
            _ => return Err(DownloadError::Failed),
        }
        let mut file = OpenOptions::new()
            .create(true)
            .write(true)
            .append(have > 0)
            .truncate(have == 0)
            .open(&part)
            .map_err(disk)?;
        let mut buffer = vec![0; 1 << 16];
        progress(have);
        loop {
            if cancel.load(Ordering::Relaxed) {
                return Err(DownloadError::Canceled);
            }
            let read = response
                .read(&mut buffer)
                .map_err(|_| DownloadError::Offline)?;
            if read == 0 {
                break;
            }
            have += read as u64;
            if have > spec.size {
                drop(file);
                let _ = fs::remove_file(&part);
                return Err(DownloadError::Checksum);
            }
            file.write_all(&buffer[..read]).map_err(disk)?;
            progress(have);
        }
        file.sync_all().map_err(disk)?;
        if have < spec.size {
            return Err(DownloadError::Offline);
        }
    }
    if !verify(&part, spec) {
        let _ = fs::remove_file(&part);
        return Err(DownloadError::Checksum);
    }
    fs::rename(&part, &target).map_err(disk)?;
    Ok(target)
}
