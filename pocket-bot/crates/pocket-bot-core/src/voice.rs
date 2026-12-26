use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum VoiceError {
    #[error("Local voice is not available in this build")]
    Unavailable,
}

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
}
