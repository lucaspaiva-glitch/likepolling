use anyhow::{bail, ensure, Context, Result};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
    time::Duration,
};

struct Asset {
    name: &'static str,
    url: &'static str,
    sha256: &'static str,
    bytes: u64,
}

const ASSETS: [Asset; 4] = [
    Asset {
        name: "nomic.gguf",
        url: "https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF/resolve/0188c9bf409793f810680a5a431e7b899c46104c/nomic-embed-text-v1.5.Q4_K_M.gguf",
        sha256: "d4e388894e09cf3816e8b0896d81d265b55e7a9fff9ab03fe8bf4ef5e11295ac",
        bytes: 84_106_624,
    },
    Asset {
        name: "qwen.gguf",
        url: "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf",
        sha256: "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
        bytes: 1_117_320_736,
    },
    Asset {
        name: "whisper.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny.bin",
        sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
        bytes: 77_691_713,
    },
    Asset {
        name: "whisper.zip",
        url: "https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.3/whisper-bin-x64.zip",
        sha256: "d824b1e37599f882b396e73f1ee0bfd5d0529f700314c48311dcbd00b803321d",
        bytes: 3_968_674,
    },
];

const WHISPER_FILES: [&str; 5] = [
    "whisper-cli.exe",
    "whisper.dll",
    "ggml.dll",
    "ggml-base.dll",
    "ggml-cpu.dll",
];

pub struct Brain {
    pub root: PathBuf,
    pub runtimes: PathBuf,
}

impl Brain {
    fn llama(&self, name: &str) -> PathBuf {
        self.runtimes
            .join(format!("{name}{}", std::env::consts::EXE_SUFFIX))
    }

    pub fn ready(&self) -> bool {
        self.llama("llama-cli").is_file()
            && self.llama("llama-embedding").is_file()
            && ASSETS[..3].iter().all(|a| {
                self.root
                    .join(a.name)
                    .metadata()
                    .is_ok_and(|m| m.len() == a.bytes)
            })
            && WHISPER_FILES
                .iter()
                .all(|f| self.root.join("whisper").join(f).is_file())
    }

    pub fn download(&self, progress: impl Fn(&str)) -> Result<()> {
        ensure!(
            cfg!(all(windows, target_arch = "x86_64")),
            "Brain download is available in the Windows x64 installer."
        );
        ensure!(
            self.llama("llama-cli").is_file() && self.llama("llama-embedding").is_file(),
            "The local runtime is missing. Reinstall Learning Bot."
        );
        fs::create_dir_all(&self.root)?;
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_connect(Some(Duration::from_secs(30)))
            .timeout_recv_body(Some(Duration::from_secs(3600)))
            .build()
            .into();
        for asset in &ASSETS {
            let target = self.root.join(asset.name);
            if asset.name == "whisper.zip"
                && WHISPER_FILES
                    .iter()
                    .all(|f| self.root.join("whisper").join(f).is_file())
            {
                continue;
            }
            progress(match asset.name {
                "nomic.gguf" => "Setting up the search model…",
                "qwen.gguf" => "Setting up the answer model (1.12 GB)…",
                "whisper.bin" => "Setting up the audio model…",
                _ => "Setting up the audio runtime…",
            });
            if !verified(&target, asset) {
                let mut file = tempfile::NamedTempFile::new_in(&self.root)?;
                let mut response = agent.get(asset.url).call().with_context(|| {
                    format!(
                        "Couldn't download {}. Check your connection and try again.",
                        asset.name
                    )
                })?;
                io::copy(
                    &mut response.body_mut().as_reader().take(asset.bytes + 1),
                    &mut file,
                )?;
                file.flush()?;
                ensure!(
                    verified(file.path(), asset),
                    "The {} download did not match its checksum. Try again.",
                    asset.name
                );
                file.persist(&target)?;
            }
            if asset.name == "whisper.zip" {
                let mut archive = zip::ZipArchive::new(File::open(&target)?)?;
                let dir = self.root.join("whisper");
                fs::create_dir_all(&dir)?;
                for name in WHISPER_FILES {
                    let mut item = archive.by_name(&format!("Release/{name}"))?;
                    let mut file = tempfile::NamedTempFile::new_in(&dir)?;
                    io::copy(&mut item, &mut file)?;
                    file.persist(dir.join(name))?;
                }
                fs::remove_file(target)?;
            }
        }
        Ok(())
    }

    pub fn embed(&self, texts: &[String], query: bool) -> Result<Vec<Vec<f32>>> {
        if texts.is_empty() {
            return Ok(vec![]);
        }
        let prefix = if query {
            "search_query"
        } else {
            "search_document"
        };
        let input = texts
            .iter()
            .map(|s| {
                format!(
                    "{prefix}: {}",
                    s.split_whitespace().collect::<Vec<_>>().join(" ")
                )
            })
            .collect::<Vec<_>>()
            .join("\n");
        let args = [
            "--pooling",
            "mean",
            "--flash-attn",
            "off",
            "--embd-output-format",
            "array",
            "--embd-normalize",
            "2",
            "-c",
            "8192",
            "-b",
            "8192",
            "-ub",
            "8192",
            "--no-warmup",
            "--no-escape",
        ];
        let mut cmd = private_command(&self.llama("llama-embedding"));
        let cmd = cmd
            .args(args)
            .arg("-m")
            .arg(self.root.join("nomic.gguf"))
            .args(["-f", "-"]);
        let output = with_prompt(cmd, &input)?;
        ensure!(
            output.status.success(),
            "The search model couldn't run. Check that the brain is installed."
        );
        let out = String::from_utf8(output.stdout)?;
        let start = out
            .find("[[")
            .context("The search model didn't return vectors.")?;
        let end = out
            .rfind("]]")
            .context("The search model returned incomplete vectors.")?;
        let vectors: Vec<Vec<f32>> = serde_json::from_str(&out[start..end + 2])?;
        ensure!(
            vectors.len() == texts.len()
                && vectors
                    .iter()
                    .all(|v| v.len() == 768 && v.iter().all(|n| n.is_finite())),
            "The search model returned unexpected vectors."
        );
        Ok(vectors)
    }

    pub fn generate(&self, system: &str, data: &str, max_tokens: &str) -> Result<String> {
        let data = data.replace("<|", "‹|");
        let prompt = format!("<|im_start|>system\n{system}<|im_end|>\n<|im_start|>user\n{data}<|im_end|>\n<|im_start|>assistant\n");
        let mut cmd = private_command(&self.llama("llama-cli"));
        let cmd = cmd
            .args([
                "--no-conversation",
                "--no-display-prompt",
                "--no-context-shift",
                "--no-warmup",
                "--no-escape",
                "--temp",
                "0",
                "-c",
                "2048",
                "-n",
                max_tokens,
            ])
            .arg("-m")
            .arg(self.root.join("qwen.gguf"))
            .args(["-f", "-"]);
        let output = with_prompt(cmd, &prompt)?;
        ensure!(
            output.status.success(),
            "The answer model couldn't run. Check that the brain is installed."
        );
        let response = String::from_utf8_lossy(&output.stdout);
        Ok(response
            .split("<|im_end|>")
            .next()
            .unwrap_or("")
            .trim()
            .trim_end_matches("[end of text]")
            .trim_end()
            .to_owned())
    }

    pub fn transcribe(&self, input: &Path) -> Result<String> {
        let work = tempfile::tempdir_in(&self.root)?;
        let output = work.path().join("transcript");
        let dir = self.root.join("whisper");
        let status = private_command(&dir.join("whisper-cli.exe"))
            .args(["-ng", "-l", "auto", "-ovtt", "-m"])
            .arg(self.root.join("whisper.bin"))
            .arg("-f")
            .arg(input)
            .arg("-of")
            .arg(&output)
            .output()?;
        if !status.status.success() {
            bail!("Couldn't transcribe this audio. Try a clear WAV, MP3, FLAC or OGG file.");
        }
        fs::read_to_string(output.with_extension("vtt"))
            .context("Whisper didn't return a transcript.")
    }
}

fn verified(path: &Path, asset: &Asset) -> bool {
    (|| -> io::Result<bool> {
        let mut file = File::open(path)?;
        if file.metadata()?.len() != asset.bytes {
            return Ok(false);
        }
        let mut hash = Sha256::new();
        io::copy(&mut file, &mut hash)?;
        Ok(format!("{:x}", hash.finalize()) == asset.sha256)
    })()
    .unwrap_or(false)
}

fn private_command(binary: &Path) -> Command {
    let mut cmd = Command::new(binary);
    cmd.current_dir(binary.parent().expect("runtime directory"))
        .stdin(Stdio::null())
        .env_clear();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        if let Some(root) = std::env::var_os("SystemRoot") {
            cmd.env("SystemRoot", root);
        }
        cmd.creation_flags(0x08000000);
    }
    cmd
}

fn with_prompt(cmd: &mut Command, prompt: &str) -> Result<Output> {
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let mut pipe = child
        .stdin
        .take()
        .context("Couldn't open the private model input.")?;
    std::thread::scope(|scope| {
        let writer = scope.spawn(move || pipe.write_all(prompt.as_bytes()));
        let output = child.wait_with_output()?;
        if output.status.success() {
            writer
                .join()
                .map_err(|_| anyhow::anyhow!("Couldn't write to the model input."))??;
        }
        Ok(output)
    })
}
