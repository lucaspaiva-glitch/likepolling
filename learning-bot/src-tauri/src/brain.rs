use anyhow::{bail, ensure, Context, Result};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
    time::Duration,
};

pub(crate) struct Asset {
    pub name: &'static str,
    pub url: &'static str,
    pub sha256: &'static str,
    pub bytes: u64,
}

const ASSETS: [Asset; 3] = [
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
];

pub struct Brain {
    pub root: PathBuf,
    pub runtimes: PathBuf,
}

impl Brain {
    fn runtime(&self, name: &str) -> PathBuf {
        self.runtimes
            .join(format!("{name}{}", std::env::consts::EXE_SUFFIX))
    }

    pub fn has_runtimes(&self) -> bool {
        [
            "llama-cli",
            "llama-embedding",
            "llama-tokenize",
            "whisper-cli",
        ]
        .iter()
        .all(|name| self.runtime(name).is_file())
    }

    pub fn ready(&self) -> bool {
        self.has_runtimes()
            && ASSETS.iter().all(|a| {
                self.root
                    .join(a.name)
                    .metadata()
                    .is_ok_and(|m| m.len() == a.bytes)
            })
    }

    pub fn download(&self, progress: impl Fn(&str)) -> Result<()> {
        ensure!(
            cfg!(all(windows, target_arch = "x86_64")),
            "Brain download is available in the Windows x64 installer."
        );
        ensure!(
            self.has_runtimes(),
            "Part of the app is missing. Please reinstall Learning Bot."
        );
        fs::create_dir_all(&self.root)?;
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_connect(Some(Duration::from_secs(30)))
            .timeout_recv_body(Some(Duration::from_secs(3600)))
            .build()
            .into();
        for asset in &ASSETS {
            let target = self.root.join(asset.name);
            progress(match asset.name {
                "nomic.gguf" => "Getting ready to read your notes…",
                "qwen.gguf" => "Getting ready to answer you. This is the biggest download…",
                "whisper.bin" => "Getting ready to listen to recordings…",
                _ => unreachable!(),
            });
            if !verified(&target, asset) {
                let mut file = tempfile::NamedTempFile::new_in(&self.root)?;
                let retry = "The download stopped. Check your internet connection and choose Get my brain again.";
                let mut response = agent.get(asset.url).call().context(retry)?;
                io::copy(
                    &mut response.body_mut().as_reader().take(asset.bytes + 1),
                    &mut file,
                )
                .context(retry)?;
                file.flush()?;
                ensure!(
                    verified(file.path(), asset),
                    "The download didn't finish correctly. Choose Get my brain to try again."
                );
                file.persist(&target)?;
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
        let mut cmd = private_command(&self.runtime("llama-embedding"));
        let cmd = cmd
            .args(args)
            .arg("-m")
            .arg(self.root.join("nomic.gguf"))
            .args(["-f", "-"]);
        let output = with_prompt(cmd, &input)?;
        ensure!(
            output.status.success(),
            "I couldn't read that. Try again, or reinstall Learning Bot if it keeps happening."
        );
        let out = String::from_utf8(output.stdout)?;
        let start = out
            .find("[[")
            .context("I couldn't read that. Try a smaller file or a few lines of notes.")?;
        let end = out
            .rfind("]]")
            .context("I couldn't finish reading that. Try a smaller file.")?;
        let vectors: Vec<Vec<f32>> = serde_json::from_str(&out[start..end + 2])
            .context("I couldn't read that. Try a smaller file.")?;
        ensure!(
            vectors.len() == texts.len()
                && vectors
                    .iter()
                    .all(|v| v.len() == 768 && v.iter().all(|n| n.is_finite())),
            "I couldn't finish reading that. Try a smaller file."
        );
        Ok(vectors)
    }

    pub fn fits_answer(&self, prompt: &str, output_tokens: usize, context: usize) -> Result<bool> {
        let mut cmd = private_command(&self.runtime("llama-tokenize"));
        let output = with_prompt(
            cmd.args(["--stdin", "--ids", "--no-escape", "-m"])
                .arg(self.root.join("qwen.gguf")),
            prompt,
        )?;
        ensure!(
            output.status.success(),
            "I couldn't read your question. Try again."
        );
        let tokens: Vec<i32> = serde_json::from_slice(&output.stdout)
            .context("I couldn't read your question. Try again.")?;
        Ok(tokens.len() + output_tokens + 4 <= context)
    }

    pub fn generate_prompt(
        &self,
        prompt: &str,
        max_tokens: usize,
        context: usize,
    ) -> Result<String> {
        let mut cmd = private_command(&self.runtime("llama-cli"));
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
                &context.to_string(),
                "-n",
                &max_tokens.to_string(),
            ])
            .arg("-m")
            .arg(self.root.join("qwen.gguf"))
            .args(["-f", "-"]);
        let output = with_prompt(cmd, prompt)?;
        ensure!(
            output.status.success(),
            "I couldn't finish the answer. Try again in a moment."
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
        let status = private_command(&self.runtime("whisper-cli"))
            .args(["-ng", "-l", "auto", "-ovtt", "-m"])
            .arg(self.root.join("whisper.bin"))
            .arg("-f")
            .arg(input)
            .arg("-of")
            .arg(&output)
            .output()?;
        if !status.status.success() {
            bail!("I couldn't read that recording. Try a clear WAV, MP3, FLAC or Ogg Vorbis file.");
        }
        fs::read_to_string(output.with_extension("vtt")).context(
            "I couldn't turn that recording into text. Try a shorter or clearer recording.",
        )
    }
}

pub fn prompt(system: &str, data: &str) -> String {
    let data = data.replace("<|", "‹|");
    format!("<|im_start|>system\n{system}<|im_end|>\n<|im_start|>user\n{data}<|im_end|>\n<|im_start|>assistant\n")
}

pub(crate) fn download_assets(root: &Path, assets: &[Asset]) -> Result<()> {
    fs::create_dir_all(root)?;
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(30)))
        .timeout_recv_body(Some(Duration::from_secs(3600)))
        .build()
        .into();
    for asset in assets {
        let target = root.join(asset.name);
        if verified(&target, asset) {
            continue;
        }
        let mut file = tempfile::NamedTempFile::new_in(root)?;
        let mut response = agent.get(asset.url).call()?;
        io::copy(&mut response.body_mut().as_reader().take(asset.bytes + 1), &mut file)?;
        file.flush()?;
        ensure!(verified(file.path(), asset), "The offline download did not match its checksum.");
        file.persist(target)?;
    }
    Ok(())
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

pub(crate) fn private_command(binary: &Path) -> Command {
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
