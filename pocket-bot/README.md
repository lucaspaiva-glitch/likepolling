# Pocket Bot

## Desktop shell

The v23 browser simulation still runs from `ui/index.html`. The Tauri shell uses the system key store and encrypted app-local SQLite, opens files or folders only after native selection or a drop, and saves one-tap Markdown exports in Downloads without replacing existing files. Install an offline Like Polling export through **Choose bundle**, or place it at `pocket-brain.sqlite` in the app's local data directory. Opening or searching the licensed offline brain checks public worldwide and US feeds in the background at most once every six hours per app session. It sends no search terms or Brand Book content, keeps successful text updates in a separate app-local SQLite cache, and leaves the original bundle and its snapshot tables untouched. Manual live trends remain separate and opt-in. The mobile host will need native storage and file adapters before shipping.

From `pocket-bot/`, run `cargo test --all-features` for the core and headless command layer. Check the desktop crate separately with `cargo check --manifest-path src-tauri/Cargo.toml`; on Linux it requires pkg-config, GTK 3 and WebKitGTK 4.1 development packages. The voice crate builds whisper.cpp from source, so every host also needs CMake, a C++ compiler and libclang (on Windows: Visual Studio Build Tools, CMake and LLVM with `LIBCLANG_PATH` set); Linux also needs the ALSA development package.

## Auto-updater & release signing

1. Configure GitHub Actions before the first release. Use the existing updater key if any shipped build trusts it; otherwise generate one with `cargo tauri signer generate -w /secure/path/pocket-bot.key`. Set repository variable `POCKET_BOT_TAURI_PUBLIC_KEY` to the generated public key, and store the private key as `TAURI_SIGNING_PRIVATE_KEY` and its password (if applicable) as `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep a secure backup and never commit the private key or password. A previously installed build with the placeholder key needs a new installer once.
2. The brain export needs `SUPABASE_ACCESS_TOKEN` or `SUPABASE_URL` plus `SUPABASE_SERVICE_ROLE_KEY` (falls back to `SUPABASE_KEY`). Run **Pocket Bot release** manually with a version (defaults to the checked-in version), or push a `pocket-bot-vX.Y.Z` tag. Both paths default to draft. The workflow builds all five editions for Windows x64 NSIS and macOS Universal, and attaches the installers, updater bundles, and signed manifests. Tauri updater signatures are separate from Apple notarization or Windows code signing.
3. Publish only after approval and a staging update check. Keep drafts and prereleases off the stable feed: `https://www.likepolling.com/releases/pocket-bot/<edition>/latest.json` and its sibling `.sig` redirect to assets of the repository's latest stable GitHub Release. Keep that release a Pocket Bot release. Do not edit manifests after signing or replace a published version's assets. The optional Actions variable `POCKET_BOT_ANDROID_APK_URL_TEMPLATE` can use `{edition}`, `{version}`, and `{tag}`; without it, the per-edition Android `version.json` is only a hook with no APK URL. The workflow does not build or update Android apps.

For staging, host the draft updater bundles and their signed manifests separately, with the URLs set before signing the staging manifests. Set `POCKET_BOT_UPDATER_ENDPOINT` in the installed app's environment to the staging HTTPS manifest URL; the signature must still come from the configured key. Keep app identifiers and Windows install scope unchanged. Update from an older signed build and verify it relaunches on the new version with its encrypted Brand Book, partner memory, and Gumroad unlock intact.

## Voice

Hold **Mic** or `Ctrl+Space` to talk, double-tap to lock hands-free, and press `Esc` to cancel. Text lands in the chat input for editing. Audio is transcribed on the device and never stored.

The spoken-reply controls and `TtsEngine` boundary are in place, but this build does not ship a Kokoro runtime or download model assets. Standard sherpa-onnx builds bring in the BSD-3-Clause KISS FFT dependency, which is outside the strict MIT/Apache-2.0 requirement. Until a compliant backend is available, Spoken voice stays off. The interface requires 48 kHz, 16-bit stereo PCM and OS shared-mode playback only.

The first Mic tap downloads a pinned [whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp) model into app-local data: `ggml-small` (488 MB), or `ggml-base` (148 MB) when the computer reports less than 6 GiB of memory. The download resumes after interruption and the file is used only after its SHA-256 matches. Silero VAD v5.1.2 (MIT) ships inside the app. Recording uses the default input device at its own format; on Windows this is WASAPI shared mode, never exclusive.

`pocket-bot-voice` implements the `VoiceEngine` trait from `pocket-bot-core`, so another engine such as sherpa-onnx can replace whisper.cpp. `.cargo/config.toml` turns off `GGML_NATIVE` so builds do not depend on the build machine's CPU. On x86, voice needs AVX2, FMA, F16C and BMI2 (most processors since 2013); on others Pocket Bot says so instead of running whisper.cpp. To also transcribe the test fixture with a real model, set `POCKET_BOT_WHISPER_MODEL=/path/to/ggml-base.bin` when running the tests.

Activation uses the Like Polling API at `/api/v1/pocket-bot/activate`. Configure `POCKET_BOT_GUMROAD_PRODUCT_ID`, `SUPABASE_URL` and the service-role `SUPABASE_KEY` on the API host, not in the installer. Set `POCKET_BOT_ACTIVATE_URL` at native build time only to use a different HTTPS activation endpoint. Each key includes one Windows, one Mac, one Android and one iPhone web app slot. Reinstalling the same native edition reuses its slot if its device-local OS credential is still present. The native app saves only an unlock receipt in the encrypted Brand Book and reads it offline on later launches. Native Android activation still needs a host-provided secure key store. The browser simulation does not activate real keys.

## iPhone Home Screen app

Open `/pocket-bot/app` (or `/pocket-bot/ios`) directly. On iPhone, use Safari's Share → Add to Home Screen first, then open the installed app, choose your bot, and activate with the Gumroad key online. Use `?bot=alan` (or another edition) to preselect a bot and its Home Screen icon.

The app caches its hardware room, sound kit, and offline reply engine. The activation receipt, conversation, and selected files stay in the app's IndexedDB; files are not uploaded. No ongoing license check is required. Clearing browser or Home Screen data, removing the app, or browser storage eviction can remove the receipt and device identity. Safari and the Home Screen app may use separate storage, so activate in the place you plan to use.

## Rust core

Each installer is locked to one bot. All five editions have the same Brand Book, offline data engine and memory tools. Use **Memory** to read, edit or delete what your bot remembers, or ask “What do you remember about me?” Each native edition has its own app-data location and credential-store namespace. The native store encrypts those notes with the existing Brand Book database; the browser preview uses unencrypted local storage instead. The offline Partner Card rubric is in `eval/promptfooconfig.yaml`; run it from `pocket-bot/` with an existing Promptfoo installation and cached Cargo dependencies.

### Build an edition

From `pocket-bot/` on the installer’s target OS, with the Tauri v2 Cargo CLI and native prerequisites installed:

```sh
node scripts/build-edition.mjs --edition walt --dry-run
node scripts/build-edition.mjs --edition walt --prepare
node scripts/build-edition.mjs --edition walt
```

Choose `lucas`, `walt`, `arnold`, `alan` or `carlos` with `--edition` or `POCKET_BOT_EDITION` (default: Lucas). If `src-tauri/resources/pocket-brain.sqlite` exists, the script includes it in the installer. Preview rooms in the browser at `ui/index.html?edition=walt`; that query has no effect in the native app. Each edition includes its own studio portrait PNG and installer icons.

Each installer includes its edition's room pack and cues for offline use. A newer room pack in `assets/pocket-bot/room-packs/v1/` may update a room’s predefined decorative prop, its short hover label, and its optional sound independently of installer releases. Increase the pack’s `revision` when publishing changes. Colors, figure, title, personality and voice remain fixed.

Leave `room_sound` as `null` to keep the built-in cues and no ambience. To add sound, place edition-prefixed WAVs (up to 2 MiB each) beside the manifest and set `room_sound` to an object with any of `entry_chime`, `room_tone`, `reply` and `file_drop`, for example `{"entry_chime":"alan-entry-v1.wav","reply":"alan-reply-v1.wav","file_drop":"alan-file-drop-v1.wav"}`. Use a roughly 0.6 s chime and a seamless loop mastered to −34 dB RMS. The chime replaces the wake cue when reopening chat; a **Room tone** toggle appears only when a loop is configured. Tone starts off and stops when chat closes or sound is muted. Both use Pocket Bot’s existing cue volume, and the normal wake cue still works if the WAV is unavailable. `reply` replaces the button tap and chat reply cues, and `file_drop` plays when files are taken in; render both with `python pocket-bot/scripts/render-room-kits.py`.

Only one desktop instance can own a local workspace at a time; this prevents stale snapshots from replacing another window's edits.

`pocket-bot-core` does not depend on Tauri, a WebView or a Windows path convention. Use it from a host that owns permissions, app-data paths and desktop or mobile UI. Ordinarily the app enables `desktop-keyring,desktop-trash` on supported desktop builds. Mobile hosts supply their own native `KeyStore`, `TrashAdapter` and `FilePickerAdapter` (including any picker grant lifetime) or keep unavailable actions disabled. Never use the `test-adapters` feature in a release.

- Pass the Brand Book its key from the platform's credential store. Keep the encrypted database and move journal under app-private storage; use a journal outside the folder being organized. A shipped Like Polling brain is a separate, read-only bundle. Optional ABI relations are queried only when present.
- The default Markdown download is a local, plain-language document. Optional recipient-encrypted packs use version `PBP\x01` followed by the fixed-width X-Wing encapsulation and HPKE ciphertext with authentication tag. The suite uses HPKE base mode (no sender authentication), X-Wing (ML-KEM-768 + X25519), HKDF-SHA256 and AES-256-GCM. It has no OS credential, file path or keychain identifier in the envelope. Treat the version byte as part of the format contract and recheck draft-suite interoperability before shipping.
- Excluded or corrupt files stay in place. Apply only a preview explicitly confirmed by the user. Retain the original Rust plan in the host; do not take a file move plan back from the frontend. Moves use an exclusive rename and fail rather than replace a file or copy/unlink across filesystems. Trash depends on platform support and does not fall back to deletion.
- Optional `network` uses Rust TLS 1.3 with the AWS-LC hybrid group only, requests only the Like Polling `/api/v1/` origin, and disables redirects. If the server cannot negotiate the hybrid group, use the offline brain instead. Do not pass imported private files or Brand Book content into API query parameters.
- The reviewed dependency choices require permissive licenses beyond MIT/Apache: X-Wing pulls in BSD-3-Clause X25519 code, and AWS-LC includes ISC/BSD terms. See [dependency vetting](CRATES_VETTING.md); do not ship under a strict MIT/Apache-only policy without resolving those exceptions.

Run `cargo test -p pocket-bot-core` for the offline core alone. No downloaded model, microphone or network access is needed to run the tests after obtaining the dependencies.
