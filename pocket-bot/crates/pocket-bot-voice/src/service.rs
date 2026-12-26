use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    thread,
};

use pocket_bot_core::voice::{VoiceEngine, VoiceError};
use serde::Serialize;

use crate::{
    capture::{Microphone, Recording, SystemMicrophone},
    models::{self, ModelSpec},
    whisper::{WhisperEngine, processor_supported},
};

type Loader = Box<dyn Fn(&Path) -> Result<Box<dyn VoiceEngine>, VoiceError> + Send + Sync>;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct VoiceStatus {
    pub available: bool,
    /// `missing`, `downloading`, `ready` or `error`.
    pub state: &'static str,
    pub error: Option<&'static str>,
    pub received: u64,
    pub total: u64,
}

#[derive(Default)]
struct Download {
    running: bool,
    received: u64,
    error: Option<&'static str>,
    cancel: Arc<AtomicBool>,
}

/// Push-to-talk for one host. Errors are stable codes that the UI translates.
pub struct VoiceService {
    dir: PathBuf,
    model: ModelSpec,
    microphone: Box<dyn Microphone>,
    loader: Loader,
    engine: Mutex<Option<Box<dyn VoiceEngine>>>,
    recording: Mutex<Option<(u64, Box<dyn Recording>)>>,
    sessions: AtomicU64,
    download: Arc<Mutex<Download>>,
    supported: bool,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn code(error: VoiceError) -> &'static str {
    match error {
        VoiceError::NoSpeech => "no-speech",
        VoiceError::Checksum => "checksum",
        VoiceError::Model | VoiceError::Unavailable => "model",
        VoiceError::UnsupportedLocale | VoiceError::Transcription => "transcribe",
    }
}

impl VoiceService {
    /// `dir` is app-private storage supplied by the host.
    pub fn new(dir: PathBuf) -> Self {
        Self::with_parts(
            dir,
            models::default_model(),
            Box::new(SystemMicrophone),
            Box::new(|path| Ok(Box::new(WhisperEngine::load(path)?))),
        )
    }

    pub fn with_parts(
        dir: PathBuf,
        model: ModelSpec,
        microphone: Box<dyn Microphone>,
        loader: Loader,
    ) -> Self {
        Self {
            dir,
            model,
            microphone,
            loader,
            engine: Mutex::new(None),
            recording: Mutex::new(None),
            sessions: AtomicU64::new(0),
            download: Arc::default(),
            supported: processor_supported(),
        }
    }

    pub fn status(&self) -> VoiceStatus {
        let download = lock(&self.download);
        let state = if download.running {
            "downloading"
        } else if models::installed(&self.dir, &self.model) {
            "ready"
        } else if download.error.is_some() {
            "error"
        } else {
            "missing"
        };
        VoiceStatus {
            available: self.supported,
            state,
            error: download.error.filter(|_| state == "error"),
            received: download.received,
            total: self.model.size,
        }
    }

    /// Starts the model download in the background unless it is running or done.
    pub fn prepare(&self) -> VoiceStatus {
        {
            let mut download = lock(&self.download);
            if !download.running && !models::installed(&self.dir, &self.model) {
                *download = Download {
                    running: true,
                    ..Download::default()
                };
                let (shared, cancel) = (self.download.clone(), download.cancel.clone());
                let (dir, model) = (self.dir.clone(), self.model.clone());
                thread::spawn(move || {
                    let result = models::download(&dir, &model, &cancel, |received| {
                        lock(&shared).received = received;
                    });
                    let mut download = lock(&shared);
                    download.running = false;
                    download.error = result
                        .err()
                        .filter(|err| *err != models::DownloadError::Canceled)
                        .map(models::DownloadError::code);
                });
            }
        }
        self.status()
    }

    pub fn cancel_download(&self) {
        lock(&self.download).cancel.store(true, Ordering::Relaxed);
    }

    /// Opens the microphone and returns the session to stop or cancel.
    pub fn start(&self) -> Result<u64, &'static str> {
        if !self.supported {
            return Err("processor");
        }
        if !models::installed(&self.dir, &self.model) {
            return Err("model");
        }
        let mut recording = lock(&self.recording);
        recording.take();
        let session = self.sessions.fetch_add(1, Ordering::Relaxed) + 1;
        let started = self.microphone.record().map_err(|_| "microphone")?;
        *recording = Some((session, started));
        Ok(session)
    }

    fn take(&self, session: u64) -> Option<Box<dyn Recording>> {
        let mut recording = lock(&self.recording);
        recording
            .take_if(|(current, _)| *current == session)
            .map(|(_, recording)| recording)
    }

    pub fn cancel(&self, session: u64) {
        drop(self.take(session));
    }

    /// Closes the microphone, then transcribes on this device.
    pub fn stop(&self, session: u64, locale: &str) -> Result<String, &'static str> {
        let audio = self.take(session).ok_or("transcribe")?.finish();
        if audio.mono.is_empty() {
            return Err("microphone");
        }
        let mut engine = lock(&self.engine);
        if engine.is_none() {
            let path = self.dir.join(&self.model.name);
            if !models::verify(&path, &self.model) {
                let _ = fs::remove_file(&path);
                lock(&self.download).error = Some("checksum");
                return Err("checksum");
            }
            *engine = Some((self.loader)(&path).map_err(code)?);
        }
        engine
            .as_ref()
            .ok_or("model")?
            .transcribe_pcm(&audio.mono, audio.sample_rate, locale)
            .map_err(code)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unsupported_processor_is_refused_before_any_download() {
        let dir = PathBuf::from("unused");
        let mut service = VoiceService::new(dir);
        service.supported = false;
        assert!(!service.status().available);
        assert_eq!(service.start(), Err("processor"));
    }
}
