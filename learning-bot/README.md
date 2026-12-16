# Like Polling + Pocket Bot

An isolated Windows x64 desktop prototype. The orb is designed for a €5 one-time purchase, with no trial or add-ons. This branch does not change the live site, create a checkout, or publish an installer to customers.

1. From the **Pocket Bot Windows installer** Actions run, download and unzip **Pocket-Bot-Windows-x64**. Run the unsigned NSIS installer only if you trust that build. Open **Like Polling + Pocket Bot** from Start.
2. Drop files from Explorer onto the orb, or hover over it and click **Add files** to pick them from Desktop or Documents. The orb acknowledges the drop, says what it could read, and asks what you want to know. The first import needs about 1.3 GB for the offline reading and answer models.
3. Tap the orb to talk, and tap again to stop. Voice downloads about 150 MB the first time it’s used. Allow microphone access for English voice questions, or hover and use **Ask quietly**. With keyboard focus on the orb, press **Down Arrow** to open the menu. Answers appear separately and can be copied or dismissed; citations are expandable.
4. The hover menu has **Explore Like Polling** for the 20 sections. Offline examples are dated snapshots, not current figures. The bundled sample PDF opens without internet. Live Like Polling pages open directly in a separate, top-level desktop window; the source link is a fallback if the live view fails. The bot’s own YouTube lookups display only raw fields, ask the saved-data endpoint at most once an hour per section, and do not persist results. YouTube’s Terms and Google’s Privacy Policy are linked alongside those views.
5. In the hover menu’s **My bot** section, name the orb, change its pin setting or remove a source. The level keeps growing as the bot learns distinct files. Drag the orb to move it and use the tray to bring it back after hiding it.

Pocket Bot introduces itself on first launch. Say or type **Help** to see the steps again, or ask **What do you know?** to see its current level and the files it has learned.

## Privacy and uninstall

Dropped files and microphone audio are processed locally. Teaching the bot adds to its private searchable library; it does not retrain a model, upload the source, or contribute it to a shared training pool. A shared training feature would need a separate, explicit opt-in and review of rights, personal data, retention and deletion. Retrieval already improves answers as you add relevant context without putting a training workload on the PC.

To remove the previous prototype or this one from your PC, quit it from the tray, open **Settings → Apps → Installed apps**, and uninstall **Learning Bot** or **Like Polling + Pocket Bot**. To remove the library and downloaded brains too, open `%LOCALAPPDATA%\com.likepolling.learningbot` and delete that folder, if present. This does not delete your original documents. Pocket Bot intentionally retains the original application identifier so a replacement install can use the previous local library.

## Build and tests

With Node 24, Rust and [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/), run `npm ci`, `npm test`, `npm run build` and `cargo test --locked --manifest-path src-tauri/Cargo.toml` here. The Windows workflow builds private CPU-only executables and an unsigned NSIS installer. No model server or cloud inference runs.

Voice uses MIT Silero VAD, Apache-2.0 sherpa-onnx streaming Zipformer, and Apache-2.0 Kokoro-82M ONNX with the Apache-2.0 Misaki English ONNX phonemizer; see [model notices](voice/model-notices.txt). The sherpa build disables its built-in TTS, so no eSpeak is built or shipped. Whisper remains the existing importer for supported audio files only, not the microphone stack. Pinned weights are SHA-256 verified before installation.

Offline examples come from the site’s public GitHub and politics snapshots, [GDELT and WDI](https://www.likepolling.com/api/services-data), [SEC EDGAR](https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json), Like Polling’s Brazil holiday data, and the site’s [public sample PDF](https://www.likepolling.com/services#inside).
