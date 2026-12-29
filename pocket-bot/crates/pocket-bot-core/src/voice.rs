use std::{
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

use serde::Serialize;
use thiserror::Error;

use crate::persona::{PersonaId, VoiceProfile};

/// Sample rate expected by Whisper, Silero VAD and sherpa-onnx speech models.
pub const SPEECH_SAMPLE_RATE: u32 = 16_000;

pub const TTS_SAMPLE_RATE_HZ: u32 = 48_000;
pub const TTS_CHANNELS: u16 = 2;
pub const TTS_BITS_PER_SAMPLE: u16 = 16;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AudioShareMode {
    SharedOnly,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct TtsAudioFormat {
    pub sample_rate_hz: u32,
    pub channels: u16,
    pub bits_per_sample: u16,
    pub share_mode: AudioShareMode,
}

impl Default for TtsAudioFormat {
    fn default() -> Self {
        Self {
            sample_rate_hz: TTS_SAMPLE_RATE_HZ,
            channels: TTS_CHANNELS,
            bits_per_sample: TTS_BITS_PER_SAMPLE,
            share_mode: AudioShareMode::SharedOnly,
        }
    }
}

#[derive(Clone, Copy, Debug, Error, PartialEq, Eq)]
pub enum TtsError {
    #[error("Offline spoken voice is not available in this build.")]
    Unavailable,
    #[error("Turn on spoken voice first.")]
    Disabled,
    #[error("There is no reply to speak.")]
    Empty,
    #[error("Could not prepare the offline voice model.")]
    Model,
    #[error("Local spoken voice playback failed.")]
    Playback,
    #[error("Spoken voice stopped.")]
    Stopped,
    #[error("A reply is already playing.")]
    Busy,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct TtsStatus {
    pub available: bool,
    pub enabled: bool,
    pub model_cached: bool,
    pub format: TtsAudioFormat,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct TtsSynthesisResult {
    pub persona: PersonaId,
    pub format: TtsAudioFormat,
}

pub trait TtsEngine: Send + Sync {
    fn status(&self) -> TtsStatus;
    fn set_enabled(&self, enabled: bool) -> Result<TtsStatus, TtsError>;
    fn ensure_model_cached(&self) -> Result<(), TtsError>;
    fn synthesize_for_persona(
        &self,
        persona: PersonaId,
        text: &str,
    ) -> Result<TtsSynthesisResult, TtsError>;
    fn stop_barge_in(&self);
}

pub trait KokoroBackend: Send + Sync {
    fn ensure_model_cached(&self, cache: &Path) -> Result<(), TtsError>;
    fn speak_shared(
        &self,
        cache: &Path,
        profile: &VoiceProfile,
        text: &str,
        format: TtsAudioFormat,
        stopped: &AtomicBool,
    ) -> Result<(), TtsError>;
}

pub struct SherpaKokoroTtsBoundary {
    backend: Option<Box<dyn KokoroBackend>>,
    cache: PathBuf,
    state: Mutex<TtsState>,
    stopped: AtomicBool,
    prepare: Mutex<()>,
}

#[derive(Default)]
struct TtsState {
    enabled: bool,
    model_cached: bool,
    playing: bool,
    activation: u64,
}

impl SherpaKokoroTtsBoundary {
    pub fn new(data: &Path, backend: Option<Box<dyn KokoroBackend>>) -> Self {
        Self {
            backend,
            cache: data.join("tts-models").join("kokoro-82m-sherpa-onnx"),
            state: Mutex::new(TtsState::default()),
            stopped: AtomicBool::new(true),
            prepare: Mutex::new(()),
        }
    }
}

impl TtsEngine for SherpaKokoroTtsBoundary {
    fn status(&self) -> TtsStatus {
        let state = self.state.lock().unwrap_or_else(|error| error.into_inner());
        TtsStatus {
            available: self.backend.is_some(),
            enabled: state.enabled,
            model_cached: state.model_cached,
            format: TtsAudioFormat::default(),
        }
    }

    fn set_enabled(&self, enabled: bool) -> Result<TtsStatus, TtsError> {
        let activation = {
            let mut state = self.state.lock().map_err(|_| TtsError::Model)?;
            state.activation = state.activation.wrapping_add(1);
            if !enabled {
                state.enabled = false;
                self.stopped.store(true, Ordering::Release);
            }
            state.activation
        };
        if enabled {
            self.ensure_model_cached()?;
            let mut state = self.state.lock().map_err(|_| TtsError::Model)?;
            if activation == state.activation {
                state.enabled = true;
            }
        }
        Ok(self.status())
    }

    fn ensure_model_cached(&self) -> Result<(), TtsError> {
        let backend = self.backend.as_ref().ok_or(TtsError::Unavailable)?;
        let _prepare = self.prepare.lock().map_err(|_| TtsError::Model)?;
        if !self.status().model_cached {
            backend.ensure_model_cached(&self.cache)?;
            self.state.lock().map_err(|_| TtsError::Model)?.model_cached = true;
        }
        Ok(())
    }

    fn synthesize_for_persona(
        &self,
        persona: PersonaId,
        text: &str,
    ) -> Result<TtsSynthesisResult, TtsError> {
        let backend = self.backend.as_ref().ok_or(TtsError::Unavailable)?;
        let text = text.trim();
        if text.is_empty() {
            return Err(TtsError::Empty);
        }
        {
            let mut state = self.state.lock().map_err(|_| TtsError::Playback)?;
            if !state.enabled {
                return Err(TtsError::Disabled);
            }
            if state.playing {
                return Err(TtsError::Busy);
            }
            self.stopped.store(false, Ordering::Release);
            state.playing = true;
        }
        let format = TtsAudioFormat::default();
        let result = backend.speak_shared(
            &self.cache,
            &persona.card().voice_profile,
            text,
            format,
            &self.stopped,
        );
        let mut state = self.state.lock().map_err(|_| TtsError::Playback)?;
        state.playing = false;
        if self.stopped.load(Ordering::Acquire) {
            return Err(TtsError::Stopped);
        }
        result?;
        Ok(TtsSynthesisResult { persona, format })
    }

    fn stop_barge_in(&self) {
        let _state = self.state.lock().unwrap_or_else(|error| error.into_inner());
        self.stopped.store(true, Ordering::Release);
    }
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum VoiceError {
    #[error("Local voice is not available in this build")]
    Unavailable,
    #[error("That language is not supported by local voice")]
    UnsupportedLocale,
    #[error("No speech was heard")]
    NoSpeech,
    #[error("The voice model could not be loaded")]
    Model,
    #[error("The voice model failed its checksum")]
    Checksum,
    #[error("Local transcription failed")]
    Transcription,
}

/// Host-independent speech-to-text boundary. Any on-device engine (whisper.cpp,
/// sherpa-onnx) takes mono PCM at the capture rate plus the UI locale.
pub trait VoiceEngine: Send + Sync {
    fn available(&self) -> bool;
    fn transcribe_pcm(
        &self,
        mono_samples: &[i16],
        sample_rate_hz: u32,
        locale: &str,
    ) -> Result<String, VoiceError>;
}

#[derive(Default)]
pub struct UnavailableVoice;

impl VoiceEngine for UnavailableVoice {
    fn available(&self) -> bool {
        false
    }

    fn transcribe_pcm(&self, _: &[i16], _: u32, _: &str) -> Result<String, VoiceError> {
        Err(VoiceError::Unavailable)
    }
}

/// The spoken language for each Like Polling UI locale.
pub fn speech_language(locale: &str) -> Option<&'static str> {
    Some(match locale {
        "en" | "en-GB" => "en",
        "pt" | "pt-PT" => "pt",
        "es" => "es",
        "fr" => "fr",
        "de" => "de",
        "ru" => "ru",
        "uk" => "uk",
        "zh" => "zh",
        "hi" => "hi",
        "ko" => "ko",
        "ja" => "ja",
        _ => return None,
    })
}

/// Converts mono PCM to normalized floats at [`SPEECH_SAMPLE_RATE`].
pub fn to_speech_samples(mono_samples: &[i16], sample_rate_hz: u32) -> Vec<f32> {
    if sample_rate_hz == 0 || mono_samples.is_empty() {
        return Vec::new();
    }
    let sample = |i: usize| f32::from(mono_samples[i.min(mono_samples.len() - 1)]) / 32768.0;
    let step = f64::from(sample_rate_hz) / f64::from(SPEECH_SAMPLE_RATE);
    let len = (mono_samples.len() as f64 / step).round() as usize;
    (0..len)
        .map(|i| {
            let start = i as f64 * step;
            if step <= 1.0 {
                let (at, part) = (start as usize, start.fract() as f32);
                return sample(at) * (1.0 - part) + sample(at + 1) * part;
            }
            // Averaging the covered input filters most of what would alias.
            let end = (start + step).min(mono_samples.len() as f64);
            let (mut sum, mut at) = (0.0, start);
            while end - at > 1e-9 {
                let next = (at.floor() + 1.0).min(end);
                sum += f64::from(sample(at as usize)) * (next - at);
                at = next;
            }
            (sum / (end - start).max(1e-9)) as f32
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, mpsc};

    struct TestKokoro {
        cache: mpsc::Sender<PathBuf>,
        playback: mpsc::Sender<u32>,
    }

    impl KokoroBackend for TestKokoro {
        fn ensure_model_cached(&self, path: &Path) -> Result<(), TtsError> {
            self.cache.send(path.to_owned()).unwrap();
            Ok(())
        }

        fn speak_shared(
            &self,
            _: &Path,
            profile: &VoiceProfile,
            _: &str,
            format: TtsAudioFormat,
            stopped: &AtomicBool,
        ) -> Result<(), TtsError> {
            assert_eq!(format.sample_rate_hz, 48_000);
            assert_eq!(format.channels, 2);
            assert_eq!(format.bits_per_sample, 16);
            assert_eq!(format.share_mode, AudioShareMode::SharedOnly);
            self.playback.send(profile.speaker_id).unwrap();
            while !stopped.load(Ordering::Acquire) {
                std::thread::yield_now();
            }
            Ok(())
        }
    }

    #[test]
    fn tts_caches_on_enable_and_passes_the_active_partner_to_shared_playback() {
        let (cache, prepared) = mpsc::channel();
        let (playback, started) = mpsc::channel();
        let data = tempfile::tempdir().unwrap();
        let engine = Arc::new(SherpaKokoroTtsBoundary::new(
            data.path(),
            Some(Box::new(TestKokoro { cache, playback })),
        ));
        assert!(!engine.status().enabled);
        assert!(!engine.status().model_cached);
        assert_eq!(prepared.try_recv(), Err(mpsc::TryRecvError::Empty));
        assert_eq!(
            engine.synthesize_for_persona(PersonaId::Carlos, "Hi"),
            Err(TtsError::Disabled)
        );
        assert!(engine.set_enabled(true).unwrap().model_cached);
        assert_eq!(
            prepared.recv().unwrap(),
            data.path().join("tts-models/kokoro-82m-sherpa-onnx")
        );
        assert_eq!(
            engine.synthesize_for_persona(PersonaId::Carlos, " "),
            Err(TtsError::Empty)
        );
        for persona in PersonaId::all() {
            let worker = Arc::clone(&engine);
            let run = std::thread::spawn(move || worker.synthesize_for_persona(persona, "Hi"));
            assert_eq!(
                started.recv().unwrap(),
                persona.card().voice_profile.speaker_id
            );
            assert_eq!(
                engine.synthesize_for_persona(persona, "Other"),
                Err(TtsError::Busy)
            );
            engine.stop_barge_in();
            assert_eq!(run.join().unwrap(), Err(TtsError::Stopped));
        }
        assert!(!engine.set_enabled(false).unwrap().enabled);
        assert!(engine.set_enabled(true).unwrap().enabled);
        assert_eq!(prepared.try_recv(), Err(mpsc::TryRecvError::Empty));
    }

    #[test]
    fn no_backend_never_claims_to_have_enabled_spoken_voice() {
        let tts = SherpaKokoroTtsBoundary::new(Path::new("unused"), None);
        assert!(!tts.status().available);
        assert_eq!(tts.set_enabled(true), Err(TtsError::Unavailable));
        assert!(!tts.status().enabled);
        assert!(!tts.status().model_cached);
    }

    #[test]
    fn voice_stub_does_not_process_audio() {
        let voice = UnavailableVoice;
        assert!(!voice.available());
        assert_eq!(
            voice.transcribe_pcm(&[], 0, "en"),
            Err(VoiceError::Unavailable)
        );
        assert_eq!(
            voice.transcribe_pcm(&[0, 1, 0], 48_000, "pt"),
            Err(VoiceError::Unavailable)
        );
    }

    #[test]
    fn every_ui_locale_has_a_speech_language() {
        for locale in [
            "en", "en-GB", "pt", "pt-PT", "es", "fr", "de", "ru", "uk", "zh", "hi", "ko", "ja",
        ] {
            assert_eq!(speech_language(locale), Some(&locale[..2]), "{locale}");
        }
        assert_eq!(speech_language("it"), None);
        assert_eq!(speech_language(""), None);
    }

    #[test]
    fn capture_rates_become_16khz_speech_samples() {
        for rate in [8_000, 16_000, 44_100, 48_000, 96_000] {
            let second = vec![16_384_i16; rate as usize];
            let out = to_speech_samples(&second, rate);
            assert_eq!(out.len(), 16_000, "{rate}");
            assert!(out.iter().all(|s| (s - 0.5).abs() < 1e-4), "{rate}");
        }
        assert!(to_speech_samples(&[], 48_000).is_empty());
        assert!(to_speech_samples(&[1], 0).is_empty());
    }
}
