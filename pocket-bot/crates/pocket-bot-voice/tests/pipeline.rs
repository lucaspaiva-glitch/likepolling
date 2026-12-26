use std::{
    fs,
    io::{Read, Write},
    net::TcpListener,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

use pocket_bot_core::voice::{VoiceEngine, VoiceError, to_speech_samples};
use pocket_bot_voice::{
    capture::{Audio, Microphone, Recording},
    models::{self, DownloadError, ModelSpec},
    service::VoiceService,
    whisper::{SileroVad, WhisperEngine},
};
use sha2::{Digest, Sha256};

/// 11 seconds of public-domain speech from the whisper.cpp samples.
fn fixture() -> (Vec<i16>, u32) {
    let wav = include_bytes!("fixtures/jfk.wav");
    assert_eq!(&wav[0..4], b"RIFF");
    let mut at = 12;
    let mut rate = 0;
    loop {
        let size = u32::from_le_bytes(wav[at + 4..at + 8].try_into().unwrap()) as usize;
        let body = &wav[at + 8..at + 8 + size];
        match &wav[at..at + 4] {
            b"fmt " => {
                assert_eq!(body[2], 1, "mono");
                rate = u32::from_le_bytes(body[4..8].try_into().unwrap());
            }
            b"data" => {
                let samples = body
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|b| i16::from_le_bytes([b[0], b[1]]))
                    .collect();
                return (samples, rate);
            }
            _ => {}
        }
        at += 8 + size + size % 2;
    }
}

fn spec(url: String, bytes: &[u8]) -> ModelSpec {
    ModelSpec {
        name: "model.bin".into(),
        url,
        sha256: Sha256::digest(bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect(),
        size: bytes.len() as u64,
    }
}

/// Serves `body` once per connection, honoring a `Range` start.
fn serve(body: Vec<u8>) -> (String, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/model.bin", listener.local_addr().unwrap());
    let resumed = Arc::new(AtomicUsize::new(0));
    let seen = resumed.clone();
    thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut request = [0; 4096];
            let read = stream.read(&mut request).unwrap();
            let request = String::from_utf8_lossy(&request[..read]).to_lowercase();
            let from = request
                .split("range: bytes=")
                .nth(1)
                .and_then(|rest| rest.split('-').next()?.parse::<usize>().ok());
            seen.store(from.unwrap_or(0), Ordering::SeqCst);
            let status = if from.is_some() {
                "206 Partial Content"
            } else {
                "200 OK"
            };
            let body = &body[from.unwrap_or(0)..];
            let head = format!(
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(body);
        }
    });
    (url, resumed)
}

#[test]
fn production_models_are_pinned_and_low_memory_uses_base() {
    let gib = 1024 * 1024 * 1024;
    let small = models::model_for_memory(8 * gib - 200_000_000);
    let base = models::model_for_memory(4 * gib);
    assert_eq!(small.name, "ggml-small.bin");
    assert_eq!(base.name, "ggml-base.bin");
    assert_eq!(models::model_for_memory(0), base);
    for model in [small, base] {
        assert!(model.url.starts_with("https://huggingface.co/"));
        assert!(!model.url.contains("/main/"));
        assert_eq!(model.sha256.len(), 64);
    }
}

#[test]
fn download_reports_progress_resumes_and_rejects_bad_bytes() {
    let body: Vec<u8> = (0..300_000_u32).map(|i| i as u8).collect();
    let (url, resumed) = serve(body.clone());
    let dir = tempfile::tempdir().unwrap();
    let model = spec(url.clone(), &body);
    let cancel = AtomicBool::new(false);

    fs::write(dir.path().join("model.bin.part"), &body[..1000]).unwrap();
    let mut seen = vec![];
    let path = models::download(dir.path(), &model, &cancel, |n| seen.push(n)).unwrap();
    assert_eq!(fs::read(&path).unwrap(), body);
    assert_eq!(resumed.load(Ordering::SeqCst), 1000);
    assert_eq!(seen.first(), Some(&1000));
    assert_eq!(seen.last(), Some(&300_000));
    assert!(seen.windows(2).all(|pair| pair[0] <= pair[1]));

    fs::remove_file(&path).unwrap();
    let tampered = ModelSpec {
        sha256: "0".repeat(64),
        ..model.clone()
    };
    assert_eq!(
        models::download(dir.path(), &tampered, &cancel, |_| {}),
        Err(DownloadError::Checksum)
    );
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);

    cancel.store(true, Ordering::Relaxed);
    assert_eq!(
        models::download(dir.path(), &model, &cancel, |_| {}),
        Err(DownloadError::Canceled)
    );
    assert!(!models::installed(dir.path(), &model));
}

#[test]
fn download_without_a_connection_reports_offline() {
    let port = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let dir = tempfile::tempdir().unwrap();
    let model = spec(format!("http://127.0.0.1:{port}/model.bin"), b"model");
    assert_eq!(
        models::download(dir.path(), &model, &AtomicBool::new(false), |_| {}),
        Err(DownloadError::Offline)
    );
}

#[test]
fn silero_vad_keeps_fixture_speech_and_drops_silence() {
    let dir = tempfile::tempdir().unwrap();
    let mut vad = SileroVad::load(dir.path()).unwrap();
    let (pcm, rate) = fixture();
    let speech = to_speech_samples(&pcm, rate);
    let mut padded = vec![0.0; 3 * 16_000];
    padded.extend(&speech);
    padded.extend(vec![0.0; 3 * 16_000]);

    let kept = vad.speech(&padded).unwrap().unwrap().len();
    assert!(
        kept > speech.len() * 8 / 10 && kept < speech.len() + 16_000,
        "kept {kept} of {}",
        speech.len()
    );
    assert!(vad.speech(&vec![0.0; 3 * 16_000]).unwrap().is_none());
}

struct FakeMicrophone {
    open: Arc<AtomicUsize>,
    rate: u32,
}

struct FakeRecording {
    open: Arc<AtomicUsize>,
    rate: u32,
}

impl Microphone for FakeMicrophone {
    fn record(&self) -> Result<Box<dyn Recording>, String> {
        self.open.fetch_add(1, Ordering::SeqCst);
        Ok(Box::new(FakeRecording {
            open: self.open.clone(),
            rate: self.rate,
        }))
    }
}

impl Recording for FakeRecording {
    fn finish(self: Box<Self>) -> Audio {
        let (mono, _) = fixture();
        Audio {
            mono,
            sample_rate: self.rate,
        }
    }
}

impl Drop for FakeRecording {
    fn drop(&mut self) {
        self.open.fetch_sub(1, Ordering::SeqCst);
    }
}

struct Echo;

impl VoiceEngine for Echo {
    fn available(&self) -> bool {
        true
    }

    fn transcribe_pcm(&self, pcm: &[i16], rate: u32, locale: &str) -> Result<String, VoiceError> {
        Ok(format!("{locale}:{rate}:{}", pcm.len()))
    }
}

fn service(dir: PathBuf, model: ModelSpec) -> (VoiceService, Arc<AtomicUsize>) {
    let open = Arc::new(AtomicUsize::new(0));
    let microphone = FakeMicrophone {
        open: open.clone(),
        rate: 16_000,
    };
    let service = VoiceService::with_parts(
        dir,
        model,
        Box::new(microphone),
        Box::new(|_| Ok(Box::new(Echo))),
    );
    (service, open)
}

fn settle(service: &VoiceService) {
    let started = Instant::now();
    while service.status().state == "downloading" {
        assert!(started.elapsed() < Duration::from_secs(30));
        thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn first_use_downloads_then_records_cancels_and_transcribes() {
    let body = b"a verified model".to_vec();
    let (url, _) = serve(body.clone());
    let dir = tempfile::tempdir().unwrap();
    let (service, open) = service(dir.path().join("models"), spec(url, &body));
    assert_eq!(service.status().state, "missing");
    assert_eq!(service.start(), Err("model"));
    assert_eq!(open.load(Ordering::SeqCst), 0);

    service.prepare();
    settle(&service);
    assert_eq!(service.status().state, "ready");

    let canceled = service.start().unwrap();
    service.cancel(canceled);
    assert_eq!(open.load(Ordering::SeqCst), 0);
    assert_eq!(service.stop(canceled, "en"), Err("transcribe"));

    let first = service.start().unwrap();
    let second = service.start().unwrap();
    assert_eq!(open.load(Ordering::SeqCst), 1);
    service.cancel(first);
    assert_eq!(service.stop(second, "pt-PT").unwrap(), "pt-PT:16000:176000");
    assert_eq!(open.load(Ordering::SeqCst), 0);
}

#[test]
fn a_damaged_model_is_removed_before_it_is_loaded() {
    let dir = tempfile::tempdir().unwrap();
    let model = spec("http://127.0.0.1:1/model.bin".into(), b"good");
    fs::write(dir.path().join("model.bin"), b"evil").unwrap();
    let (service, _) = service(dir.path().to_owned(), model);
    let session = service.start().unwrap();
    assert_eq!(service.stop(session, "en"), Err("checksum"));
    assert!(!dir.path().join("model.bin").exists());
    assert_eq!(service.status().error, Some("checksum"));
}

#[test]
fn failed_download_surfaces_an_error_code() {
    let dir = tempfile::tempdir().unwrap();
    let model = spec("http://127.0.0.1:1/model.bin".into(), b"model");
    let (service, _) = service(dir.path().to_owned(), model);
    service.prepare();
    settle(&service);
    let status = service.status();
    assert_eq!((status.state, status.error), ("error", Some("offline")));
}

/// Runs the real engine when a verified whisper.cpp model is supplied:
/// `POCKET_BOT_WHISPER_MODEL=/path/ggml-base.bin cargo test --all-features`.
#[test]
fn whisper_transcribes_the_fixture_when_a_model_is_supplied() {
    let Some(path) = std::env::var_os("POCKET_BOT_WHISPER_MODEL").map(PathBuf::from) else {
        eprintln!("skipped: POCKET_BOT_WHISPER_MODEL is not set");
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    let model = dir.path().join("model.bin");
    fs::copy(path, &model).unwrap();
    let engine = WhisperEngine::load(&model).unwrap();
    let (pcm, rate) = fixture();
    let started = Instant::now();
    let text = engine.transcribe_pcm(&pcm, rate, "en").unwrap();
    eprintln!("{:?}: {text}", started.elapsed());
    assert!(text.to_lowercase().contains("ask not what your country"));
    assert_eq!(
        engine.transcribe_pcm(&vec![0; 48_000], 16_000, "en"),
        Err(VoiceError::NoSpeech)
    );
    assert_eq!(
        engine.transcribe_pcm(&pcm, rate, "xx"),
        Err(VoiceError::UnsupportedLocale)
    );
}
