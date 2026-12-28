# Pocket Bot v1 — Rust dependency vetting

Checked 2026-12-26 against the [crates.io sparse index](https://index.crates.io/config.json) (highest non-yanked stable release) and the published Cargo manifests. Newer prereleases are shown where applicable; these are vetted versions, not a resolved application lockfile. Desktop means Linux, Windows and macOS; mobile means Android and iOS. “Candidate” describes manifest/source compatibility, not a successful target build.

| Crate | Vetted stable | Published license | Desktop | Android / iOS | Milestone 1 choice |
| --- | --- | --- | --- | --- | --- |
| `ignore` | 0.4.35 | Unlicense OR MIT | Linux compile smoke | Candidate; only walks files the app can access | Use for scoped, ignore-aware scanning. |
| `czkawka_core` | 12.0.2 | MIT | No GUI dependency in the core itself; heavy unconditional image, RAW/JXL, SVG and media stack | Has mobile cfg branches, but no native Trash there; full graph not verified | Skip for duplicate scanning; use `ignore` + BLAKE3 with file-size grouping, then prefix and full hashes, following the fclones pattern without importing fclones. |
| `blake3` | 1.8.9 | CC0-1.0 OR Apache-2.0 OR Apache-2.0 WITH LLVM-exception | Linux compile smoke with `pure` | Candidate; `pure` avoids native C/assembly build inputs | Use under Apache-2.0. |
| `lofty` | 0.26.0 | MIT OR Apache-2.0 | Linux compile smoke | Candidate; Rust audio tag parsing, no platform decoder required | Use for audio metadata, not transcription. |
| `xberg` | 1.5.5 | MIT | Published; Rust 1.99 minimum; no compile claim | Has mobile features, but the umbrella presets are broad; no compile claim | Keep extraction local; test narrowly selected format features (e.g. `pdf-native`) with defaults off. Leave OCR, ONNX, URL ingestion and service features out of this profile. |
| `csv` | 1.4.0 | Unlicense/MIT | Linux compile smoke | Candidate; Rust parser | Use for `00 - Sample Index.csv`; read TXT/Markdown directly with bounded Rust I/O. No Xberg needed for these inputs. |
| `rusqlite` | 0.44.0 | MIT | Linux smoke: `bundled-sqlcipher` + FTS5 + sqlite-vec in one engine | Candidate with target C SDK and target crypto linkage; not built | Use one SQLite engine for the encrypted Brand Book and separate read-only brain. For SQLCipher, validate target OpenSSL/CommonCrypto linkage; `bundled-sqlcipher-vendored-openssl` is an alternative. Do not silently fall back to plaintext SQLite. |
| `aes-gcm` | 0.11.1 | Apache-2.0 OR MIT | Linux compile smoke | Candidate; Rust implementation | Established AES-256-GCM library for encrypted blobs. |
| `argon2` | 0.6.0 | MIT OR Apache-2.0 | Linux compile smoke | Candidate; Rust implementation | Use Argon2id where passphrase derivation is needed. |
| `keyring` | 4.2.0 (`5.0.0-alpha.1` newer) | MIT OR Apache-2.0 | Native Windows/macOS stores and Linux Secret Service; host runtime not checked | Apple Keychain and Android Keystore-backed store available; Android requires explicit store and JNI application context | Select native stores per target. No plaintext or mock key store fallback for real data. Keychain support alone does not imply Secure Enclave backing. |
| `zeroize` | 1.9.2 | Apache-2.0 OR MIT | Linux compile smoke | Candidate; Rust implementation | Use for in-memory key material. |
| `sqlite-vec` | 0.1.9 (`0.1.10-alpha.4` newer) | MIT/Apache-2.0 | Linux smoke: statically registered into SQLCipher, `vec_version()` works | Candidate; its C source needs the target C toolchain | Statically register with the bundled engine rather than loading arbitrary extension files. Both FTS5 and vector capability work without a model. |
| `fastembed` | 8.1.2 | Apache-2.0 | Default features include ONNX Runtime binary download and Hugging Face access; not built | No verified Android/iOS ONNX runtime, tokenizer and model packaging path | Optional Cargo feature, off by default. For an offline profile, disable default/network features and use vetted local runtime/model assets. Keep FTS5 available without it. |
| `trash` | 5.4.2 | MIT | Linux compile smoke; Windows Recycle Bin, macOS Trash and Freedesktop backends | Source excludes Android/iOS; not a mobile backend | Use only on supported targets. On mobile use a permissioned OS/provider Trash operation if available for that file; otherwise mark Trash unavailable, never unlink. |
| `rustls` | 0.23.49 (`0.24.0-dev.4` newer) | Apache-2.0 OR ISC OR MIT | Source confirms `X25519MLKEM768` in AWS-LC provider | Candidate with AWS-LC native toolchain | Explicit TLS 1.3 and AWS-LC. PQ preference is not enforcement: if hybrid is required, restrict groups and verify the negotiated group against the actual endpoint. |
| `aws-lc-rs` | 1.20.0 | ISC AND (Apache-2.0 OR ISC) | Native C/C++ toolchain; provider build not verified | Candidate with Android NDK / Apple SDK; no target build | Required by the requested provider. **Not MIT/Apache-only**; `aws-lc-sys` 0.48.0 also includes ISC and BSD-3-Clause terms. Resolve the license requirement before shipping. |
| `ml-kem` | 0.3.8 | Apache-2.0 OR MIT | Linux compile smoke | Candidate; Rust implementation | ML-KEM-768 primitive; does not by itself implement a hybrid export format. AWS-LC also exposes ML-KEM-768. |
| `x25519-dalek` | 3.0.0 | BSD-3-Clause | Rust implementation; not built | Candidate; no target build | **Not MIT/Apache-only.** If already using AWS-LC, its X25519 support avoids adding Dalek; it does not remove AWS-LC's own license exception. |
| `tauri` | 2.13.1 (`3.0.0-alpha.7` newer) | Apache-2.0 OR MIT | GTK/WebKitGTK on Linux, WebView2 on Windows, WKWebView on macOS | Android SDK/NDK + system WebView; Xcode + WKWebView for iOS | Stay on v2. Desktop-only window features, scoped file access and native mobile Trash/credential adapters need target-specific handling. |

## Integration and verification gates

- **Encryption and export:** The 1-tap `.md` deliverable and recipient-encrypted portable wrapping are separate concerns. TLS key exchange is not a portable file format. The listed primitives do not settle an export envelope; select a maintained, reviewed hybrid envelope implementation with an explicit format and interoperability tests, rather than concatenating shared secrets or inventing a protocol.
- **Offline brain:** The current exporter writes `brain_meta`, `documents`, `documents_fts`, `document_embeddings` and `snap_*`. The last is a family of source snapshots; `document_embeddings` is a regular table, not evidence of a prebuilt `vec0` index. Add read-only capability checks for Arnold's `mep_templates`, `stage_gate_scorecards` and ABI Category Tracker / Opportunity Mapping views and use the final names/columns from that PR. Absence is normal for an older bundle; keep base reading/search available, but distinguish malformed data or query errors from a missing optional capability.
- **What ran:** A standalone Linux x86-64 Cargo smoke test linked the selected local crates and confirmed SQLCipher, FTS5 and static sqlite-vec together. This does not validate encrypted persistence, OS keyrings, TLS negotiation, Installer/WebView behavior, mobile linkage or model loading. The shell has only the Linux Rust target and is missing `pkg-config`, CMake and the mobile toolchains. Verify the final locked graph, native builds and runtime behavior per target (including Windows installer and scoped mobile file APIs); recheck transitive and bundled model/asset licenses.

## Milestone 2 voice

| Dependency | Version | License | Note |
| --- | --- | --- | --- |
| `whisper-rs` / `whisper-rs-sys` (bundles whisper.cpp) | 0.16.0 / 0.15.0 | Unlicense (whisper.cpp: MIT) | Native CMake build; CPU only. Only Linux x86-64 has been built. |
| `cpal` | 0.18.2 | Apache-2.0 | Shared-mode capture on Windows; no ASIO feature. |
| `sysinfo` | 0.40.5 | MIT | Total memory, to pick the model. |
| `sha2` | 0.11.3 | MIT OR Apache-2.0 | Model checksum. |
| `webpki-roots` | 1.x | CDLA-Permissive-2.0 | Model download trust roots, as used by the `network` feature. |
| `notify` | 8.2.0 | CC0-1.0 | Linux compile and test; Windows/macOS not built | Not linked on Android/iOS | Watch Downloads and Desktop non-recursively while the app is open. |
| Silero VAD v5.1.2 (ggml) | SHA-256 `29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf` | MIT | Committed asset from `ggml-org/whisper-vad`. |
| Whisper `small` / `base` weights | pinned revision | MIT | Downloaded on first use, not distributed. |

The test fixture `jfk.wav` is the public-domain sample shipped with whisper.cpp.

## Step 3 audio

| Dependency | Version | License | Note |
| --- | --- | --- | --- |
| `symphonia` | 0.5.5 | MPL-2.0 | Disable defaults; PCM/WAV, FLAC and MP3 decoding only. No FFmpeg. |
| `ebur128` | 0.1.11 | MIT | Rust EBU R128 loudness and oversampled true peak; no C tests or C API features. |
| `hound` | 3.5.1 | Apache-2.0 | Rust PCM WAV output. |

Reuse `image` for JPEG cover art and `lofty` for WAV ID3 tags. Installer size and mobile target builds require separate measurement.
