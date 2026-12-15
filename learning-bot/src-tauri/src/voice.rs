use crate::brain::{download_assets, private_command, Asset};
use anyhow::{ensure, Context, Result};
use std::{
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdout, Command, Stdio},
    sync::{Arc, Mutex},
};
use tauri::{ipc::Response, State};

const ASSETS: &[Asset] = &[
    Asset {
        name: "silero.onnx",
        url: "https://raw.githubusercontent.com/snakers4/silero-vad/84768cefdf5a3852400e9d8237f7315d14b64a08/src/silero_vad/data/silero_vad.onnx",
        sha256: "2623a2953f6ff3d2c1e61740c6cdb7168133479b267dfef114a4a3cc5bdd788f",
        bytes: 2327524,
    },
    Asset {
        name: "encoder.onnx",
        url: "https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17/resolve/d42f2d9f7ca24806fb667456a18a9f1b60f70d16/encoder-epoch-99-avg-1.int8.onnx",
        sha256: "3810755ce7c3ab26b42a8bcf39d191308fa27fb0f53358823ba46141d03b7eb3",
        bytes: 42845182,
    },
    Asset {
        name: "decoder.onnx",
        url: "https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17/resolve/d42f2d9f7ca24806fb667456a18a9f1b60f70d16/decoder-epoch-99-avg-1.int8.onnx",
        sha256: "21e2a2acd961b3ac72f55be2f10f1a285e1b0b0ba010d7c0b6eab141411b163c",
        bytes: 539499,
    },
    Asset {
        name: "joiner.onnx",
        url: "https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17/resolve/d42f2d9f7ca24806fb667456a18a9f1b60f70d16/joiner-epoch-99-avg-1.int8.onnx",
        sha256: "e085d73b593cf9b0707f370dbd656d58327d3fe36d80d849202ef81df02cb01e",
        bytes: 259572,
    },
    Asset {
        name: "tokens.txt",
        url: "https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17/resolve/d42f2d9f7ca24806fb667456a18a9f1b60f70d16/tokens.txt",
        sha256: "49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb",
        bytes: 5048,
    },
    Asset {
        name: "misaki.onnx",
        url: "https://huggingface.co/nekwo/misaki-en-us-g2p-onnx/resolve/4b3a605d2f605318ab4f762ab9855c44106528b7/misaki-en_us-g2p.onnx",
        sha256: "757759c3e3ccb0bf59c379b1671c9834a27543ceaefd6846850823633b9665a1",
        bytes: 3438244,
    },
    Asset {
        name: "misaki.json",
        url: "https://huggingface.co/nekwo/misaki-en-us-g2p-onnx/resolve/4b3a605d2f605318ab4f762ab9855c44106528b7/misaki-en_us-g2p.json",
        sha256: "8a8e3350713b0a00102425a5d5bd6b58b34854c74a3e8d837589f55212c51658",
        bytes: 5724857,
    },
    Asset {
        name: "kokoro.onnx",
        url: "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/onnx/model_quantized.onnx",
        sha256: "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478",
        bytes: 92361116,
    },
    Asset {
        name: "voice.bin",
        url: "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/voices/af_heart.bin",
        sha256: "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b",
        bytes: 522240,
    },
];

pub struct Voice {
    directory: PathBuf,
    runtime: PathBuf,
    download: Mutex<()>,
    input: Mutex<Option<Stream>>,
}

struct Stream {
    id: u32,
    child: Child,
    output: BufReader<ChildStdout>,
}

impl Drop for Stream {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Voice {
    pub fn new(directory: PathBuf, runtimes: &std::path::Path) -> Self {
        Self {
            directory,
            runtime: runtimes.join(format!("pocket-voice{}", std::env::consts::EXE_SUFFIX)),
            download: Mutex::new(()),
            input: Mutex::new(None),
        }
    }

    fn command(&self, mode: &str) -> Command {
        let mut command = private_command(&self.runtime);
        command
            .current_dir(&self.directory)
            .arg(mode)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        command
    }
}

type Reply<T> = std::result::Result<T, String>;

async fn job<T: Send + 'static>(
    state: State<'_, Arc<Voice>>,
    action: impl FnOnce(&Voice) -> Result<T> + Send + 'static,
) -> Reply<T> {
    let voice = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || action(&voice))
        .await
        .map_err(|_| "Voice stopped unexpectedly.".to_owned())?
        .map_err(|_| "Voice isn’t available right now.".to_owned())
}

#[tauri::command]
pub async fn prepare_voice(state: State<'_, Arc<Voice>>) -> Reply<()> {
    job(state, |voice| {
        ensure!(voice.runtime.is_file(), "Voice runtime is missing.");
        let _lock = voice
            .download
            .lock()
            .map_err(|_| anyhow::anyhow!("Voice setup busy"))?;
        download_assets(&voice.directory, ASSETS)
    })
    .await
}

#[tauri::command]
pub async fn start_voice(state: State<'_, Arc<Voice>>, id: u32) -> Reply<()> {
    job(state, move |voice| {
        let mut slot = voice
            .input
            .lock()
            .map_err(|_| anyhow::anyhow!("Voice input busy"))?;
        let mut child = voice.command("asr").spawn()?;
        let output = BufReader::new(child.stdout.take().context("Voice input pipe")?);
        let mut stream = Stream { id, child, output };
        let mut ready = String::new();
        stream.output.read_line(&mut ready)?;
        ensure!(ready.trim() == "ready", "Voice input did not start.");
        *slot = Some(stream);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn stop_voice(state: State<'_, Arc<Voice>>, id: u32) -> Reply<()> {
    job(state, move |voice| {
        let mut slot = voice
            .input
            .lock()
            .map_err(|_| anyhow::anyhow!("Voice input busy"))?;
        if slot.as_ref().is_some_and(|stream| stream.id == id) {
            *slot = None;
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn voice_samples(
    state: State<'_, Arc<Voice>>,
    id: u32,
    samples: Vec<f32>,
) -> Reply<Option<String>> {
    job(state, move |voice| {
        ensure!(
            samples.is_empty() || (samples.len() == 2560 && samples.iter().all(|n| n.is_finite())),
            "Bad audio frame"
        );
        let mut slot = voice
            .input
            .lock()
            .map_err(|_| anyhow::anyhow!("Voice input busy"))?;
        let Some(stream) = slot.as_mut().filter(|stream| stream.id == id) else {
            return Ok(Some(String::new()));
        };
        if samples.is_empty() {
            drop(stream.child.stdin.take());
        } else {
            let bytes: Vec<_> = samples.into_iter().flat_map(f32::to_le_bytes).collect();
            stream
                .child
                .stdin
                .as_mut()
                .context("Voice input pipe")?
                .write_all(&bytes)?;
        }
        let mut result = String::new();
        stream.output.read_line(&mut result)?;
        if result.trim() == "+" {
            return Ok(None);
        }
        *slot = None;
        Ok(Some(
            result
                .trim_end()
                .strip_prefix('=')
                .context("Voice input stopped")?
                .to_owned(),
        ))
    })
    .await
}

#[tauri::command]
pub async fn speak_voice(state: State<'_, Arc<Voice>>, text: String) -> Reply<Response> {
    job(state, move |voice| {
        let mut child = voice.command("tts").spawn()?;
        let input: String = text.chars().take(1600).collect();
        child
            .stdin
            .take()
            .context("Speech input pipe")?
            .write_all(input.as_bytes())?;
        let output = child.wait_with_output()?;
        ensure!(
            output.status.success() && output.stdout.len() % 4 == 0,
            "Speech synthesis stopped"
        );
        Ok(Response::new(output.stdout))
    })
    .await
}
