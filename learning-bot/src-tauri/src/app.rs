use crate::{
    brain::Brain,
    library::{Answer, Citation, Library, OrganizeResult, SourceMetadata, Status},
    organizer::{DiskExportResult, DiskPlan, UndoResult},
    source::{self, MAX_BYTES},
};
use anyhow::{ensure, Context, Result};
use serde::Serialize;
use std::{
    fs::{self, File},
    io::Read,
    panic::{catch_unwind, AssertUnwindSafe},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, State, WindowEvent,
};

struct Local {
    db: PathBuf,
    brain: Brain,
    job: Mutex<()>,
}

#[derive(Serialize)]
struct Snapshot {
    ready: bool,
    runtimes_bundled: bool,
    local_brain: bool,
    library: Status,
    message: Option<String>,
    preview: Option<String>,
}

#[derive(Serialize)]
struct CreatedOutput {
    path: String,
    format: String,
    title: String,
    slide_count: usize,
    verified_count: usize,
    preview: String,
    citations: Vec<Citation>,
}

type Reply<T> = std::result::Result<T, String>;

fn run_locked<T>(mutex: &Mutex<()>, action: impl FnOnce() -> Reply<T>) -> Reply<T> {
    let _guard = mutex
        .try_lock()
        .map_err(|_| "I'm still working. Try again in a moment.".to_owned())?;
    catch_unwind(AssertUnwindSafe(action)).map_err(|_| {
        "I couldn't finish that. If you were adding a file, try another file or paste its text."
            .to_owned()
    })?
}

async fn job<T: Send + 'static>(
    state: State<'_, Arc<Local>>,
    action: impl FnOnce(&Brain, &mut Library) -> Result<T> + Send + 'static,
) -> Reply<T> {
    let local = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        run_locked(&local.job, || {
            let mut library = Library::open(&local.db).map_err(|e| e.to_string())?;
            action(&local.brain, &mut library).map_err(|e| e.to_string())
        })
    })
    .await
    .map_err(|_| "Something went wrong. Please try again.".to_owned())?
}

fn snapshot(brain: &Brain, library: &Library) -> Result<Snapshot> {
    Ok(Snapshot {
        ready: brain.ready(),
        runtimes_bundled: brain.has_runtimes(),
        local_brain: true,
        library: library.status()?,
        message: None,
        preview: None,
    })
}

#[tauri::command]
async fn status(state: State<'_, Arc<Local>>) -> Reply<Snapshot> {
    job(state, |brain, library| snapshot(brain, library)).await
}

#[tauri::command]
fn picker_directory(app: tauri::AppHandle) -> Reply<PathBuf> {
    let path = app.path();
    path.desktop_dir()
        .ok()
        .filter(|dir| dir.is_dir())
        .or_else(|| path.document_dir().ok().filter(|dir| dir.is_dir()))
        .or_else(|| path.home_dir().ok())
        .ok_or_else(|| "I couldn’t find your home folder.".to_owned())
}

#[tauri::command]
fn default_export_directory(app: tauri::AppHandle) -> Reply<PathBuf> {
    Ok(picker_directory(app)?.join("Pocket Bot Organized"))
}

#[tauri::command]
async fn download_brain(app: tauri::AppHandle, state: State<'_, Arc<Local>>) -> Reply<Snapshot> {
    job(state, move |brain, library| {
        brain.download(|p| {
            let _ = app.emit("brain-progress", p);
        })?;
        snapshot(brain, library)
    })
    .await
}

#[tauri::command]
async fn scan_drop(paths: Vec<PathBuf>) -> Reply<DropScan> {
    tauri::async_runtime::spawn_blocking(move || collect_drop(paths))
        .await
        .map_err(|e| e.to_string())
}

#[derive(Serialize, Default)]
struct DropScan {
    paths: Vec<PathBuf>,
    folders: Vec<String>,
    limited: bool,
}

fn collect_drop(paths: Vec<PathBuf>) -> DropScan {
    const MAX_FILES: usize = 250;
    const MAX_ENTRIES: usize = 5_000;
    const MAX_DEPTH: usize = 12;
    let mut scan = DropScan::default();
    let mut stack: Vec<_> = paths.into_iter().rev().map(|path| (path, 0)).collect();
    let mut visited = std::collections::HashSet::new();
    for _ in 0..MAX_ENTRIES {
        let Some((path, depth)) = stack.pop() else { return scan };
        let Ok(meta) = fs::symlink_metadata(&path) else { continue };
        if meta.file_type().is_symlink() || (depth > 0 && skip_drop_entry(&path, &meta)) {
            continue;
        }
        let kind = drop_kind(&path);
        if meta.is_dir() && kind != "logicx" {
            if depth == 0 {
                scan.folders.push(path.file_name().unwrap_or(path.as_os_str()).to_string_lossy().into_owned());
            }
            if depth >= MAX_DEPTH {
                scan.limited = true;
            } else if let Ok(entries) = fs::read_dir(&path) {
                let mut children: Vec<_> = entries.take(MAX_ENTRIES + 1).filter_map(Result::ok).map(|e| e.path()).collect();
                if children.len() > MAX_ENTRIES {
                    scan.limited = true;
                    children.truncate(MAX_ENTRIES);
                }
                children.sort_unstable();
                stack.extend(children.into_iter().rev().map(|child| (child, depth + 1)));
            }
        } else if (depth == 0 || supported_drop_kind(&kind)) && visited.insert(path.clone()) {
            if scan.paths.len() == MAX_FILES {
                scan.limited = true;
                return scan;
            }
            scan.paths.push(path);
        }
    }
    scan.limited |= !stack.is_empty();
    scan
}

fn skip_drop_entry(path: &Path, _meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if _meta.file_attributes() & (0x2 | 0x4 | 0x400) != 0 {
            return true;
        }
    }
    path.file_name().is_some_and(|name| {
        let name = name.to_string_lossy();
        name.starts_with('.') || name.eq_ignore_ascii_case("System Volume Information")
            || name.eq_ignore_ascii_case("$RECYCLE.BIN")
    })
}

fn drop_kind(path: &Path) -> String {
    path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase()
}

fn supported_drop_kind(kind: &str) -> bool {
    source::supported(kind) || source::is_image(kind) || crate::music::is_audio(kind)
        || crate::music::is_session(kind) || crate::music::is_loop(kind) || kind == "zip"
}

#[tauri::command]
async fn teach(
    state: State<'_, Arc<Local>>,
    path: Option<PathBuf>,
    title: Option<String>,
    notes: Option<String>,
    link: Option<String>,
) -> Reply<Snapshot> {
    job(state, move |brain, library| {
        let link = link.as_deref().map(str::trim).filter(|s| !s.is_empty());
        if let Some(link) = link {
            let url =
                tauri::Url::parse(link).context("Use a full https:// or http:// video link.")?;
            ensure!(
                link.len() <= 1000 && matches!(url.scheme(), "https" | "http") && url.has_host(),
                "Use a full https:// or http:// video link."
            );
        }
        let mut message = None;
        let original_path = path
            .as_ref()
            .map(|p| p.to_string_lossy().into_owned());
        let (kind, title, bytes) = if let Some(path) = path {
            let kind = drop_kind(&path);
            ensure!(
                supported_drop_kind(&kind),
                "I can’t read that file type yet. Try docs, PDFs, spreadsheets, text, images, or audio/DAW files."
            );
            let title = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("Imported source")
                .to_owned();
            if kind == "logicx" && fs::symlink_metadata(&path)?.file_type().is_dir() {
                let details = crate::music::logic_folder(&path)?;
                message = Some("I learned the Logic project details.".into());
                (
                    "logic-metadata".to_owned(),
                    title.clone(),
                    format!("Logic project: {title}\n{details}").into_bytes(),
                )
            } else {
                let file = File::open(&path).context("Couldn’t open that file.")?;
                ensure!(
                    file.metadata()?.is_file(),
                    "Choose a local file, or drop a Logic project folder."
                );
                let mut bytes = Vec::new();
                file.take((MAX_BYTES + 1) as u64).read_to_end(&mut bytes)?;
                (kind, title, bytes)
            }
        } else {
            let title = title
                .unwrap_or_default()
                .trim()
                .chars()
                .take(100)
                .collect::<String>();
            let title = if title.is_empty() {
                "Pasted notes.txt".to_owned()
            } else {
                title
            };
            (
                "txt".to_owned(),
                title,
                notes.unwrap_or_default().into_bytes(),
            )
        };
        ensure!(bytes.len() <= MAX_BYTES, "Use a file or notes under 20 MB.");
        if source::is_image(&kind) {
            let _ = library.drop_unindexed_image_duplicate(&bytes)?;
        }
        library.check_new(&bytes)?;
        let chunks = match kind.as_str() {
            "pdf" => {
                let (chunks, note) = source::parse_pdf_or_metadata(&title, &bytes)?;
                if note.is_some() {
                    message = note;
                }
                chunks
            }
            k if source::is_image(k) => source::parse_image(k, &bytes)?,
            "als" => project_chunks(&title, &crate::music::ableton(&bytes)?)?,
            "reason" => {
                message = Some("I learned the Reason project metadata.".into());
                project_chunks(&title, &crate::music::reason(&bytes))?
            }
            "logicx" | "zip" => {
                message = Some("I learned the Logic project metadata.".into());
                project_chunks(
                    &title,
                    &crate::music::logic_zip(&bytes).context(
                        "Drop a Logic project folder or a ZIP containing a .logicx project.",
                    )?,
                )?
            }
            "logic-metadata" => source::chunk([("Project details", std::str::from_utf8(&bytes)?)])?,
            "flp" | "ptx" | "rpp" => project_chunks(
                &title,
                &format!("Format: {}\nFile size: {}", kind.to_ascii_uppercase(), source::format_size(bytes.len())),
            )?,
            k if crate::music::is_loop(k) => {
                let details = format!("Audio loop: {title}\nFormat: {}\nFile size: {}", k.to_ascii_uppercase(), source::format_size(bytes.len()));
                source::chunk([("Loop details", details.as_str())])?
            }
            k if crate::music::is_audio(k) => {
                let tags = crate::music::tags(&bytes);
                if !tags.is_empty() {
                    message = Some(tags.clone());
                }
                let details = if tags.trim().is_empty() {
                    format!(
                        "Audio file: {title}\nFormat: {}\nFile size: {}",
                        k.to_ascii_uppercase(),
                        source::format_size(bytes.len())
                    )
                } else {
                    format!(
                        "Audio file: {title}\nFormat: {}\nFile size: {}\n{tags}",
                        k.to_ascii_uppercase(),
                        source::format_size(bytes.len())
                    )
                };
                let mut chunks = source::parse("txt", details.as_bytes())?;
                for chunk in &mut chunks {
                    chunk.location = "Audio metadata".into();
                }
                let supported =
                    matches!(k, "wav" | "mp3" | "flac" | "ogg") && check_audio_format(k, &bytes).is_ok();
                if supported && brain.ready() {
                    let work = tempfile::tempdir_in(&brain.root)?;
                    let input = work.path().join(format!("audio.{k}"));
                    fs::write(&input, &bytes)?;
                    if let Ok(text) = brain.transcribe(&input) {
                        if let Ok(transcript) = source::parse("vtt", text.as_bytes()) {
                            chunks.extend(transcript);
                        }
                    }
                }
                chunks
            }
            _ => source::parse(&kind, &bytes)?,
        };
        let preview_raw = chunks
            .first()
            .map(|chunk| chunk.text.split_whitespace().collect::<Vec<_>>().join(" "))
            .unwrap_or_default();
        let preview_short: String = preview_raw.chars().take(130).collect();
        let preview = if preview_raw.len() > preview_short.len() {
            format!("{}…", preview_short.trim_end())
        } else {
            preview_short
        };
        let classified_kind = if kind == "zip" { "logicx" } else { &kind };
        let (category, folder_path, tags) = source::classify(classified_kind, &title, &preview_raw);
        let meta = SourceMetadata {
            kind: classified_kind,
            category: &category,
            folder_path: &folder_path,
            tags: &tags,
            summary: &preview,
            original_path: original_path.as_deref(),
        };
        library.add_with_meta(brain, &title, link, &bytes, &chunks, &meta)?;
        let mut result = snapshot(brain, library)?;
        result.message = message;
        result.preview = if crate::music::is_audio(&kind) {
            result.message.clone().or_else(|| (!preview.is_empty()).then_some(preview))
        } else {
            (!preview.is_empty()).then_some(preview)
        };
        Ok(result)
    })
    .await
}

fn project_chunks(title: &str, details: &str) -> Result<Vec<source::Chunk>> {
    source::chunk([(
        "Project details",
        format!("Project: {title}\n{details}").as_str(),
    )])
}

const AUDIO_FORMATS: &str = "That audio format doesn't work here. Save the recording as WAV, MP3, FLAC or Ogg Vorbis and try again.";

fn check_audio_format(kind: &str, bytes: &[u8]) -> Result<()> {
    if kind == "ogg" {
        let vorbis = bytes.starts_with(b"OggS")
            && bytes
                .get(26)
                .and_then(|&segments| bytes.get(27 + usize::from(segments)..))
                .is_some_and(|packet| packet.starts_with(b"\x01vorbis"));
        ensure!(vorbis, "{AUDIO_FORMATS}");
    }
    Ok(())
}

#[tauri::command]
async fn organize_library(
    state: State<'_, Arc<Local>>,
    instruction: Option<String>,
) -> Reply<OrganizeResult> {
    job(state, move |_, library| {
        library.organize(instruction.as_deref())
    })
    .await
}

#[tauri::command]
async fn move_source(
    state: State<'_, Arc<Local>>,
    id: i64,
    folder_path: String,
    tags: Option<Vec<String>>,
) -> Reply<Snapshot> {
    job(state, move |brain, library| {
        library.move_source(id, &folder_path, tags.as_deref())?;
        snapshot(brain, library)
    })
    .await
}

#[tauri::command]
async fn preview_disk_plan(
    state: State<'_, Arc<Local>>,
    target_dir: String,
    instruction: Option<String>,
) -> Reply<DiskPlan> {
    job(state, move |_, library| {
        crate::organizer::preview_plan(library, PathBuf::from(&target_dir).as_path(), instruction.as_deref())
    })
    .await
}

#[tauri::command]
async fn apply_disk_plan(
    state: State<'_, Arc<Local>>,
    target_dir: String,
    instruction: Option<String>,
) -> Reply<DiskExportResult> {
    job(state, move |_, library| {
        crate::organizer::apply_plan(library, PathBuf::from(&target_dir).as_path(), instruction.as_deref())
    })
    .await
}

#[tauri::command]
async fn undo_disk_export(
    state: State<'_, Arc<Local>>,
    export_id: Option<i64>,
) -> Reply<UndoResult> {
    job(state, move |_, library| {
        crate::organizer::undo_export(library, export_id)
    })
    .await
}

#[tauri::command]
async fn create_output(
    app: tauri::AppHandle,
    state: State<'_, Arc<Local>>,
    topic: String,
    format: String,
    output_dir: Option<String>,
) -> Reply<CreatedOutput> {
    let default_dir = picker_directory(app)?;
    job(state, move |brain, library| {
        let built = crate::writing::build_output(library, brain, &topic, &format)?;
        let dir = output_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .unwrap_or(default_dir);
        fs::create_dir_all(&dir).context("Couldn’t create the output folder.")?;
        let base_slug: String = crate::organizer::sanitize_segment(&built.title)
            .chars()
            .take(60)
            .collect();
        let stem = if base_slug.is_empty() {
            "pocket-bot-output".to_owned()
        } else {
            base_slug
        };
        let mut dest = dir.join(format!("{stem}.{}", built.format));
        if dest.exists() {
            for n in 2..=999 {
                let candidate = dir.join(format!("{stem} ({n}).{}", built.format));
                if !candidate.exists() {
                    dest = candidate;
                    break;
                }
            }
        }
        crate::organizer::write_verified(&dest, &built.bytes)?;
        Ok(CreatedOutput {
            path: dest.to_string_lossy().into_owned(),
            format: built.format,
            title: built.title,
            slide_count: built.slide_count,
            verified_count: 1,
            preview: built.preview,
            citations: built.citations,
        })
    })
    .await
}

#[tauri::command]
async fn delete_source(state: State<'_, Arc<Local>>, id: i64) -> Reply<Snapshot> {
    job(state, move |brain, library| {
        library.delete(Some(id))?;
        snapshot(brain, library)
    })
    .await
}

#[tauri::command]
async fn ask(state: State<'_, Arc<Local>>, question: String, file_evidence: Option<bool>) -> Reply<Answer> {
    job(state, move |brain, library| {
        let question = question.trim();
        ensure!(
            !question.is_empty() && question.len() <= 650,
            "Try a shorter question."
        );
        if file_evidence == Some(true) {
            library.ask_file_evidence(question)
        } else {
            library.ask(brain, question)
        }
    })
    .await
}

fn toggle(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("pet") else {
        return;
    };
    if window.is_visible().unwrap_or(false) {
        let _ = app.emit_to("pet", "pocket-hide", ());
        let _ = window.hide();
    } else {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let root = app.path().app_local_data_dir()?;
            fs::create_dir_all(&root)?;
            let runtimes = app.path().resource_dir()?.join("runtimes");
            app.manage(Arc::new(crate::voice::Voice::new(root.join("voice"), &runtimes)));
            app.manage(Arc::new(Local {
                db: root.join("library.sqlite3"),
                brain: Brain {
                    root: root.join("brain"),
                    runtimes,
                },
                job: Mutex::new(()),
            }));
            let show = MenuItem::with_id(
                app,
                "toggle",
                "Show / hide Pocket Bot",
                true,
                None::<&str>,
            )?;
            let quit = MenuItem::with_id(app, "quit", "Quit Pocket Bot", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Like Polling + Pocket Bot")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "toggle" => toggle(app),
                    "quit" => {
                        let local = app.state::<Arc<Local>>();
                        if let Ok(_idle) = local.job.try_lock() {
                            app.exit(0);
                        } else {
                            if let Some(window) = app.get_webview_window("pet") {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                            let _ = app.emit("quit-busy", ());
                        };
                    }
                    _ => (),
                })
                .on_tray_icon_event(|tray, event| {
                    if matches!(
                        event,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        toggle(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "pet" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.emit_to("pet", "pocket-hide", ());
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            scan_drop,
            status,
            picker_directory,
            default_export_directory,
            crate::voice::prepare_voice,
            crate::voice::start_voice,
            crate::voice::stop_voice,
            crate::voice::voice_samples,
            crate::voice::speak_voice,
            crate::sections::open_section,
            crate::sections::live_section,
            crate::sections::decision_rankings,
            crate::sections::open_link,
            crate::sections::open_folder,
            crate::sections::open_output,
            crate::sections::open_sample,
            download_brain,
            teach,
            organize_library,
            move_source,
            preview_disk_plan,
            apply_disk_plan,
            undo_disk_export,
            create_output,
            delete_source,
            ask
        ])
        .run(tauri::generate_context!())
        .expect("couldn't start Pocket Bot");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expands_nested_supported_files_and_skips_hidden_folders() {
        let temp = tempfile::tempdir().unwrap();
        let folder = temp.path().join("Addictive Drums 2");
        for name in ["Sessions", ".cache", "System Volume Information"] {
            fs::create_dir_all(folder.join(name)).unwrap();
        }
        for name in ["report.pdf", "Sessions/slides.pptx", "Sessions/loop.wav", "unreadable.bin", ".cache/cache.txt", "System Volume Information/system.txt"] {
            fs::write(folder.join(name), b"fixture").unwrap();
        }
        let scan = collect_drop(vec![folder]);
        assert_eq!(scan.folders, ["Addictive Drums 2"]);
        let mut kinds = scan.paths.iter().map(|p| p.extension().unwrap().to_str().unwrap()).collect::<Vec<_>>();
        kinds.sort_unstable();
        assert_eq!(kinds, ["pdf", "pptx", "wav"]);
        assert!(!scan.limited);
    }

    #[test]
    fn rejects_ogg_opus_without_rejecting_ogg_vorbis() {
        let mut ogg = b"OggS".to_vec();
        ogg.resize(26, 0);
        ogg.extend([1, 19]);
        let mut opus = ogg.clone();
        opus.extend(b"OpusHead");
        let mut vorbis = ogg;
        vorbis.extend(b"\x01vorbis");
        assert!(check_audio_format("ogg", &opus).is_err());
        assert!(check_audio_format("ogg", &vorbis).is_ok());
    }
}
