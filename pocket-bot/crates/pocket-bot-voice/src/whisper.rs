use std::{
    fs,
    path::Path,
    sync::{Mutex, Once},
    thread,
};

use pocket_bot_core::voice::{
    SPEECH_SAMPLE_RATE, VoiceEngine, VoiceError, speech_language, to_speech_samples,
};
use whisper_rs::{
    FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters, WhisperVadContext,
    WhisperVadContextParams, WhisperVadParams,
};

const SILERO: &[u8] = include_bytes!("../assets/ggml-silero-v5.1.2.bin");

/// Keeps whisper.cpp's native logging off the console.
fn quiet() {
    static QUIET: Once = Once::new();
    QUIET.call_once(whisper_rs::install_logging_hooks);
}

/// Silero VAD, so silence and background noise never reach the transcriber.
pub struct SileroVad(WhisperVadContext);

impl SileroVad {
    pub fn load(dir: &Path) -> Result<Self, VoiceError> {
        quiet();
        let path = dir.join("ggml-silero-v5.1.2.bin");
        if fs::read(&path).ok().as_deref() != Some(SILERO) {
            fs::create_dir_all(dir).map_err(|_| VoiceError::Model)?;
            fs::write(&path, SILERO).map_err(|_| VoiceError::Model)?;
        }
        let path = path.to_str().ok_or(VoiceError::Model)?;
        let mut params = WhisperVadContextParams::new();
        // The tiny model is fastest on one thread, and idle ggml workers spin.
        params.set_n_threads(1);
        WhisperVadContext::new(path, params)
            .map(Self)
            .map_err(|_| VoiceError::Model)
    }

    /// The span from the first to the last speech in 16 kHz audio.
    pub fn speech<'a>(&mut self, samples: &'a [f32]) -> Result<Option<&'a [f32]>, VoiceError> {
        let mut params = WhisperVadParams::new();
        // Tight cuts clip quiet word edges and make Whisper mishear them.
        params.set_speech_pad(400);
        let segments = self
            .0
            .segments_from_samples(params, samples)
            .map_err(|_| VoiceError::Transcription)?;
        // Segment times are in hundredths of a second.
        let index = |time: f32| (time * SPEECH_SAMPLE_RATE as f32 / 100.0).max(0.0) as usize;
        let mut span: Option<(usize, usize)> = None;
        for segment in segments {
            let start = span.map_or(index(segment.start), |(start, _)| start);
            span = Some((start, index(segment.end)));
        }
        Ok(span
            .map(|(start, end)| &samples[start.min(samples.len())..end.min(samples.len())])
            .filter(|speech| !speech.is_empty()))
    }
}

/// The x86 build of whisper.cpp uses these instructions and crashes without them.
pub fn processor_supported() -> bool {
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    return std::arch::is_x86_feature_detected!("avx2")
        && std::arch::is_x86_feature_detected!("fma")
        && std::arch::is_x86_feature_detected!("f16c")
        && std::arch::is_x86_feature_detected!("bmi2");
    #[cfg(not(any(target_arch = "x86", target_arch = "x86_64")))]
    true
}

pub struct WhisperEngine {
    context: WhisperContext,
    vad: Mutex<SileroVad>,
}

impl WhisperEngine {
    /// `model` must already be verified against its checksum.
    pub fn load(model: &Path) -> Result<Self, VoiceError> {
        if !processor_supported() {
            return Err(VoiceError::Unavailable);
        }
        quiet();
        let dir = model.parent().ok_or(VoiceError::Model)?;
        let context = WhisperContext::new_with_params(model, WhisperContextParameters::default())
            .map_err(|_| VoiceError::Model)?;
        Ok(Self {
            context,
            vad: Mutex::new(SileroVad::load(dir)?),
        })
    }
}

impl VoiceEngine for WhisperEngine {
    fn available(&self) -> bool {
        true
    }

    fn transcribe_pcm(
        &self,
        mono_samples: &[i16],
        sample_rate_hz: u32,
        locale: &str,
    ) -> Result<String, VoiceError> {
        let language = speech_language(locale).ok_or(VoiceError::UnsupportedLocale)?;
        let samples = to_speech_samples(mono_samples, sample_rate_hz);
        if samples.is_empty() {
            return Err(VoiceError::NoSpeech);
        }
        let mut speech = self
            .vad
            .lock()
            .map_err(|_| VoiceError::Transcription)?
            .speech(&samples)?
            .ok_or(VoiceError::NoSpeech)?
            .to_vec();
        // whisper.cpp ignores clips shorter than one second.
        speech.resize(speech.len().max(SPEECH_SAMPLE_RATE as usize * 11 / 10), 0.0);
        let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        params.set_language(Some(language));
        // Leave processor time for audio software running alongside.
        let cores = thread::available_parallelism().map_or(2, usize::from);
        params.set_n_threads((cores / 2).clamp(1, 4) as i32);
        params.set_no_context(true);
        params.set_suppress_blank(true);
        params.set_suppress_nst(true);
        params.set_print_special(false);
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_print_timestamps(false);
        if language == "zh" {
            // The Chinese UI is Simplified; without a hint the model may write Traditional.
            params.set_initial_prompt("以下是普通话的句子。");
        }
        let mut state = self
            .context
            .create_state()
            .map_err(|_| VoiceError::Transcription)?;
        state
            .full(params, &speech)
            .map_err(|_| VoiceError::Transcription)?;
        let mut text = String::new();
        for segment in state.as_iter() {
            text.push_str(
                &segment
                    .to_str_lossy()
                    .map_err(|_| VoiceError::Transcription)?,
            );
        }
        let text = text.trim().to_owned();
        if text.is_empty() {
            return Err(VoiceError::NoSpeech);
        }
        Ok(text)
    }
}
