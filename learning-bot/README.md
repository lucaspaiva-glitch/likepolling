# Learning Bot · Windows prototype

Give a tiny desktop study buddy your class material. It starts blank, grows as you teach it, and uses only your library for answers. It does not retrain any model.

## Try it on Windows

1. Open the PR's **Learning Bot Windows installer** check. On the completed Actions run, download **Learning-Bot-Windows-x64** from **Artifacts** and unzip it.
2. Open the setup `.exe`. It's unsigned. If Windows SmartScreen appears, use **More info → Run anyway** only if you got the file from this PR's Actions run. Start **Learning Bot** from the Start menu. This prototype targets a Windows 11 x64 PC with AVX2, 8 GB RAM and 3 GB free disk.
3. Name your bot (or keep **Mochi**), then click **Get my brain**. It downloads about 1.3 GB once. After that, you can teach and ask with Wi‑Fi off. **Settings** changes the name later.
4. Drag several files onto the bot at once, or use **Teach → Pick files**. Try a text PDF, Word or PowerPoint file, spreadsheet, EPUB, RTF, HTML, transcript, code or plain text (up to 20 MB per file). You can also paste notes. Pictures and scanned PDFs need pasted text or a PDF with selectable text.
5. In **Ask**, try one question your notes answer and one they don't. Open a source under the answer to see where it came from.
6. In **Write**, pick a paper, essay, letter or email and enter a topic. For **Form answers**, drop a text PDF or Word form into that screen, or paste the fields one per line. Check the fields and edit the draft before copying it or saving it as Word or text. A **?** means the bot couldn't find an answer in your sources.

**Music:** Drop your own WAV, MP3, FLAC or Ogg Vorbis recordings for song details and a local attempt at transcribing the words. M4A, AAC and Opus are tags-only when readable. Drop Ableton Live Sets (.als), Logic projects (.logicx folders or ZIPs containing them), and Reason projects (.reason) for project details. Reason only gets best-effort text hints; for all three, drop an audio export to teach the bot what was recorded. The app doesn't change the projects.

Drag the top bar to move the pet. **Pin** keeps it on top. **−** hides it; use the tray icon to bring it back or quit. Five looks track the number of distinct sources taught; after Level 5 the level grows every ten more sources. More sources give the bot more material to draw from; they don't retrain it. There is no fixed library size, but large libraries use more disk and take longer to search. Your pet name and imported materials stay in your Windows user profile. Reset clears the library, not your bot's name or downloaded brain. Ask history and unsaved drafts stay in memory.

There are no accounts, polls or analytics. No pricing or checkout is included. Release speed, citation quality and laptop compatibility still need a Windows pilot.

## Develop

With Node 24, Rust and [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/), run `npm ci && npm test && npm run build` here, then `cargo test --locked --manifest-path src-tauri/Cargo.toml` and `cargo build --locked --manifest-path src-tauri/Cargo.toml`. The Windows workflow builds the CPU-only llama.cpp and whisper.cpp tools from pinned commits and bundles them in the installer. A small patch lets the bot pass prompts through stdin instead of writing them to disk. First-run setup fetches only the pinned model weights. No inference server runs.

Model and runtime notices: [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/b6368) (MIT), [whisper.cpp](https://github.com/ggml-org/whisper.cpp/tree/v1.8.3) (MIT), [Whisper Tiny](https://github.com/openai/whisper/blob/main/LICENSE) (MIT), [Nomic Embed v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF) and [Qwen2.5 1.5B Instruct](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) (Apache 2.0). PDF text extraction uses [pdf-extract](https://github.com/jrmuizel/pdf-extract) (MIT).
