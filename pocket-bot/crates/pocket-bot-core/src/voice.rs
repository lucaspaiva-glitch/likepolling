use thiserror::Error;

/// Sample rate expected by Whisper, Silero VAD and sherpa-onnx speech models.
pub const SPEECH_SAMPLE_RATE: u32 = 16_000;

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
