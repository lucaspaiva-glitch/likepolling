use crate::{
    brain::Brain,
    library::{Answer, Library, Status},
    source::{self, MAX_BYTES},
};
use anyhow::{ensure, Context, Result};
use serde::Serialize;
use std::{
    fs::{self, File},
    io::Read,
    panic::{catch_unwind, AssertUnwindSafe},
    path::PathBuf,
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
    library: Status,
    message: Option<String>,
    preview: Option<String>,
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
async fn teach(
    state: State<'_, Arc<Local>>,
    path: Option<PathBuf>,
    title: Option<String>,
    notes: Option<String>,
    link: Option<String>,
) -> Reply<Snapshot> {
    job(state, move |brain, library| {
        ensure!(brain.ready(), "Download the brain first.");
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
        let (kind, title, bytes) = if let Some(path) = path {
            let kind = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            ensure!(
                !matches!(kind.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp" | "heic" | "bmp" | "tif" | "tiff" | "svg"),
                "I can't read pictures yet. Paste the text or give me a PDF with selectable text."
            );
            ensure!(
                !matches!(kind.as_str(), "wma" | "aiff" | "aif" | "mp4" | "webm"),
                "{AUDIO_FORMATS}"
            );
            ensure!(
                source::supported(&kind) || crate::music::is_audio(&kind) || matches!(kind.as_str(), "als" | "logicx" | "reason" | "zip"),
                "I can't read that file type yet. Try saving it as a text PDF or pasting its text."
            );
            let title = path.file_name().and_then(|n| n.to_str()).unwrap_or("Imported source").to_owned();
            if kind == "logicx" && fs::symlink_metadata(&path)?.file_type().is_dir() {
                let details = crate::music::logic_folder(&path)?;
                message = Some("I learned the Logic project details I could read. Drop an audio export to teach me the recording.".into());
                ("logic-metadata".to_owned(), title.clone(), format!("Logic project: {title}\n{details}").into_bytes())
            } else {
            let file = File::open(&path).context("Couldn't open that file.")?;
            ensure!(file.metadata()?.is_file(), "Choose a local file, or drop a Logic project folder.");
            let mut bytes = Vec::new();
            file.take((MAX_BYTES + 1) as u64).read_to_end(&mut bytes)?;
            (
                kind,
                title,
                bytes,
            )
            }
        } else {
            let title = title
                .unwrap_or_default()
                .trim()
                .chars()
                .take(100)
                .collect::<String>();
            let title = if title.is_empty() {
                "Pasted notes".to_owned()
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
        library.check_new(&bytes)?;
        let chunks = match kind.as_str() {
            "als" => project_chunks(&title, &crate::music::ableton(&bytes)?)?,
            "reason" => {
                message = Some("I learned the basics of that Reason project. Drop an audio export to teach me more.".into());
                project_chunks(&title, &crate::music::reason(&bytes))?
            }
            "logicx" | "zip" => {
                message = Some("I learned the Logic project details I could read. Drop an audio export to teach me the recording.".into());
                project_chunks(&title, &crate::music::logic_zip(&bytes).context("Drop a Logic project folder or a ZIP containing a .logicx project.")?)?
            }
            "logic-metadata" => source::chunk([("Project details", std::str::from_utf8(&bytes)?)])?,
            kind if crate::music::is_audio(kind) => {
                let tags = crate::music::tags(&bytes);
                let mut chunks = source::chunk([("Song details", tags.as_str())])?;
                let supported = matches!(kind, "wav" | "mp3" | "flac" | "ogg") && check_audio_format(kind, &bytes).is_ok();
                if supported {
                    let work = tempfile::tempdir_in(&brain.root)?;
                    let input = work.path().join(format!("audio.{kind}"));
                    fs::write(&input, &bytes)?;
                    match brain.transcribe(&input) {
                        Ok(text) => match source::parse("vtt", text.as_bytes()) {
                            Ok(transcript) => chunks.extend(transcript),
                            Err(_) if !text.contains("-->") => {
                                if chunks.is_empty() {
                                    chunks = source::chunk([("Song details", format!("Recording: {title}").as_str())])?;
                                }
                                message = Some("I learned the song details. I didn't find any words in the recording.".into());
                            }
                            Err(error) => return Err(error),
                        },
                        Err(_) if !chunks.is_empty() => message = Some("I learned the song details, but couldn't read the recording.".into()),
                        Err(error) => return Err(error),
                    }
                } else {
                    ensure!(!chunks.is_empty(), "{AUDIO_FORMATS}");
                    message = Some("I learned the song details. To teach me words from the recording, use WAV, MP3, FLAC or Ogg Vorbis.".into());
                }
                chunks
            }
            _ => source::parse(&kind, &bytes)?,
        };
        library.add(brain, &title, link, &bytes, &chunks)?;
        let mut result = snapshot(brain, library)?;
        result.message = message;
        result.preview = chunks.first().map(|chunk| {
            let text = chunk.text.split_whitespace().collect::<Vec<_>>().join(" ");
            let preview: String = text.chars().take(130).collect();
            if text.len() > preview.len() {
                format!("{}…", preview.trim_end())
            } else {
                preview
            }
        });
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
async fn delete_source(state: State<'_, Arc<Local>>, id: i64) -> Reply<Snapshot> {
    job(state, move |brain, library| {
        library.delete(Some(id))?;
        snapshot(brain, library)
    })
    .await
}

#[tauri::command]
async fn reset_library(state: State<'_, Arc<Local>>) -> Reply<Snapshot> {
    job(state, move |brain, library| {
        library.delete(None)?;
        snapshot(brain, library)
    })
    .await
}

#[tauri::command]
async fn ask(state: State<'_, Arc<Local>>, question: String) -> Reply<Answer> {
    job(state, move |brain, library| {
        let question = question.trim();
        ensure!(
            !question.is_empty() && question.len() <= 650,
            "Try a shorter question."
        );
        ensure!(
            brain.ready() || library.status()?.is_empty(),
            "Download the brain first."
        );
        library.ask(brain, question)
    })
    .await
}

#[tauri::command]
async fn draft(state: State<'_, Arc<Local>>, request: String, format: String) -> Reply<Answer> {
    job(state, move |brain, library| {
        let request = crate::writing::draft_topic(&request)?;
        ensure!(
            matches!(format.as_str(), "paper" | "essay" | "letter" | "email"),
            "Choose a draft type."
        );
        library.draft(brain, request, &format)
    })
    .await
}

#[tauri::command]
async fn read_form(state: State<'_, Arc<Local>>, path: PathBuf) -> Reply<String> {
    job(state, move |_, _| {
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        ensure!(
            matches!(ext.as_str(), "pdf" | "docx" | "txt" | "md" | "rtf" | "odt"),
            "Choose a PDF, Word document or text file."
        );
        let file = File::open(&path).context("Couldn't open that form.")?;
        ensure!(file.metadata()?.is_file(), "Choose a local file.");
        let mut bytes = Vec::new();
        file.take((MAX_BYTES + 1) as u64).read_to_end(&mut bytes)?;
        ensure!(bytes.len() <= MAX_BYTES, "Choose a form under 20 MB.");
        let text = source::document_sections(&ext, &bytes)?
            .into_iter()
            .map(|(_, text)| text)
            .collect::<Vec<_>>()
            .join("\n");
        Ok(crate::writing::document_fields(&text)?.join("\n"))
    })
    .await
}

#[derive(Serialize)]
struct FormAnswer {
    field: String,
    answer: Answer,
}

#[tauri::command]
async fn fill_form(state: State<'_, Arc<Local>>, fields: String) -> Reply<Vec<FormAnswer>> {
    job(state, move |brain, library| {
        crate::writing::fields(&fields)?
            .into_iter()
            .map(|field| {
                let mut answer = library.ask(
                    brain,
                    &format!("What is the answer for this form field: {field}"),
                )?;
                if answer.text == "I couldn't find that in your sources" {
                    answer.text = "?".into();
                }
                Ok(FormAnswer { field, answer })
            })
            .collect()
    })
    .await
}

#[tauri::command]
async fn save_writing(app: tauri::AppHandle, text: String, format: String) -> Reply<()> {
    use tauri_plugin_dialog::DialogExt;
    if text.len() > 250_000 || !matches!(format.as_str(), "txt" | "docx") {
        return Err("Choose a shorter draft and save it as Word or text.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let dialog = app
            .dialog()
            .file()
            .set_file_name(format!("draft.{format}"))
            .add_filter("Draft", &[&format]);
        let Some(path) = dialog.blocking_save_file() else {
            return Ok(());
        };
        let path = path
            .into_path()
            .map_err(|_| "Choose a local folder.".to_owned())?;
        let bytes = if format == "docx" {
            crate::writing::docx(&text).map_err(|_| "Couldn't create the Word file.".to_owned())?
        } else {
            text.into_bytes()
        };
        fs::write(path, bytes)
            .map_err(|_| "Couldn't save the draft. Choose another folder.".to_owned())
    })
    .await
    .map_err(|_| "Couldn't save the draft. Try again.".to_owned())?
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

#[tauri::command]
fn shape_orb_window(
    window: tauri::WebviewWindow,
    orb: [i32; 4],
    panels: Vec<[i32; 4]>,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Graphics::Gdi::{
            CombineRgn, CreateEllipticRgn, CreateRoundRectRgn, DeleteObject, SetWindowRgn, RGN_OR,
        };
        let handle = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        let scale = window.scale_factor().map_err(|e| e.to_string())?;
        let physical = move |px: i32| (f64::from(px) * scale).round() as i32;
        window
            .run_on_main_thread(move || unsafe {
                let [left, top, right, bottom] = orb.map(physical);
                let region = CreateEllipticRgn(left, top, right, bottom);
                if region.is_null() {
                    return;
                }
                for panel in panels {
                    let [left, top, right, bottom] = panel.map(physical);
                    let diameter = physical(38);
                    let shape = CreateRoundRectRgn(left, top, right, bottom, diameter, diameter);
                    if !shape.is_null() {
                        CombineRgn(region, region, shape, RGN_OR);
                        DeleteObject(shape);
                    }
                }
                if SetWindowRgn(handle as _, region, 1) == 0 {
                    DeleteObject(region);
                }
            })
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    let _ = (window, orb, panels);
    Ok(())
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
            shape_orb_window,
            status,
            picker_directory,
            crate::voice::prepare_voice,
            crate::voice::start_voice,
            crate::voice::stop_voice,
            crate::voice::voice_samples,
            crate::voice::speak_voice,
            crate::sections::open_section,
            crate::sections::live_section,
            crate::sections::open_link,
            crate::sections::open_sample,
            download_brain,
            teach,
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
    fn rejects_ogg_opus_without_rejecting_ogg_vorbis() {
        let mut ogg = b"OggS".to_vec();
        ogg.resize(26, 0);
        ogg.extend([1, 19]);
        let mut opus = ogg.clone();
        opus.extend(b"OpusHead");
        let mut vorbis = ogg;
        vorbis.extend(b"\x01vorbis");
        assert!(check_audio_format("ogg", &opus)
            .unwrap_err()
            .to_string()
            .contains("WAV"));
        assert!(check_audio_format("ogg", &vorbis).is_ok());
    }

    #[test]
    fn a_panicking_import_does_not_block_the_next_job_or_quit() {
        let mutex = Mutex::new(());
        let result = run_locked::<()>(&mutex, || panic!("bad font"));
        assert!(result.unwrap_err().contains("paste its text"));
        assert_eq!(run_locked(&mutex, || Ok(42)), Ok(42));
        assert!(mutex.try_lock().is_ok());
    }
}
