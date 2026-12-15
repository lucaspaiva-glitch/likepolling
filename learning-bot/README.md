# Learning Bot · Windows prototype

Give a tiny desktop study buddy your class material. It starts blank, grows as you teach it, and uses only your library for answers. It does not retrain any model.

## Try it on Windows

1. Open the PR's **Learning Bot Windows installer** check. On the completed Actions run, download **Learning-Bot-Windows-x64** from **Artifacts** and unzip it.
2. Open the setup `.exe`. It's unsigned. If Windows SmartScreen appears, use **More info → Run anyway** only if you got the file from this PR's Actions run. Start **Learning Bot** from the Start menu. This prototype targets a Windows 11 x64 PC with AVX2, 8 GB RAM and 3 GB free disk.
3. Name your bot (or keep **Mochi**), then click **Download brain**. It downloads about 1.28 GB and checks every download. After setup, turn off Wi‑Fi if you like; teaching, asking and studying run offline. **Settings** changes the name later.
4. Try **Teach** with a short text PDF or paste a few sentences from your notes. You can also pick TXT/MD, a transcript (TXT/SRT/VTT), or your own WAV/MP3/FLAC/OGG. A scanned PDF needs selectable text or pasted notes. Video links are optional text for citations, not downloads.
5. In **Ask**, try one question your notes answer and one they don't. Open each citation to check its excerpt. Then choose **Make cards** on the source and go to **Study**. Flip a card and rate it to schedule its next review. Check model answers and cards against your notes.

Drag the top bar to move the pet. **Pin** keeps it on top. **−** hides it; use the tray icon to bring it back or quit. Five looks track the number of distinct sources taught. Your pet name, imported copies, chunks and flashcards stay in your Windows user profile; removing a source also removes its cards. Reset clears the library, not your bot's name or downloaded brain. Ask history stays in memory and is cleared on source removal or quit.

There are no accounts, polls or analytics. No pricing or checkout is included. Release speed, citation quality and laptop compatibility still need a Windows pilot.

## Develop

With Node 24, Rust and [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/), run `npm ci && npm test && npm run build` here, then `cargo test --locked --manifest-path src-tauri/Cargo.toml` and `cargo build --locked --manifest-path src-tauri/Cargo.toml`. The desktop prototype's model setup and runtimes target Windows x64, not Linux. The Windows workflow compiles two private llama.cpp tools from a pinned commit because the upstream Windows release does not include the standalone embedding tool. A small patch lets the bot pass prompts through stdin instead of writing them to disk. The installer includes those tools; first-run setup fetches only the pinned GGUFs, Whisper Tiny weights and whisper.cpp CPU runtime. No inference server runs.

Model and runtime notices: [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/b6368) (MIT), [whisper.cpp](https://github.com/ggml-org/whisper.cpp/tree/v1.8.3) (MIT), [Whisper Tiny](https://github.com/openai/whisper/blob/main/LICENSE) (MIT), [Nomic Embed v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF) and [Qwen2.5 1.5B Instruct](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) (Apache 2.0). PDF text extraction uses [pdf-extract](https://github.com/jrmuizel/pdf-extract) (MIT); reviews use [rs-fsrs](https://github.com/open-spaced-repetition/rs-fsrs) (MIT).
