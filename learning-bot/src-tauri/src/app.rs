use crate::{
    brain::Brain,
    library::{Answer, DueCard, Library, Status},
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
    })
}

#[tauri::command]
async fn status(state: State<'_, Arc<Local>>) -> Reply<Snapshot> {
    job(state, |brain, library| snapshot(brain, library)).await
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
        let (kind, title, bytes) = if let Some(path) = path {
            let kind = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            ensure!(kind != "opus", "{AUDIO_FORMATS}");
            ensure!(
                matches!(
                    kind.as_str(),
                    "pdf" | "txt" | "md" | "srt" | "vtt" | "wav" | "mp3" | "flac" | "ogg"
                ),
                "Choose a text PDF, TXT, MD, SRT, VTT or an audio file (WAV, MP3, FLAC or Ogg Vorbis)."
            );
            let file = File::open(&path).context("Couldn't open that file.")?;
            ensure!(file.metadata()?.is_file(), "Choose a local file.");
            let mut bytes = Vec::new();
            file.take((MAX_BYTES + 1) as u64).read_to_end(&mut bytes)?;
            (
                kind,
                path.file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("Imported source")
                    .to_owned(),
                bytes,
            )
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
        let chunks = if matches!(kind.as_str(), "wav" | "mp3" | "flac" | "ogg") {
            check_audio_format(&kind, &bytes)?;
            let work = tempfile::tempdir_in(&brain.root)?;
            let input = work.path().join(format!("audio.{kind}"));
            fs::write(&input, &bytes)?;
            source::parse("vtt", brain.transcribe(&input)?.as_bytes())?
        } else {
            source::parse(&kind, &bytes)?
        };
        library.add(brain, &title, link, &bytes, &chunks)?;
        snapshot(brain, library)
    })
    .await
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
            "Ask a short question, up to 650 bytes."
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
async fn make_cards(state: State<'_, Arc<Local>>, id: i64) -> Reply<(usize, Snapshot)> {
    job(state, move |brain, library| {
        ensure!(brain.ready(), "Download the brain first.");
        let count = library.make_cards(brain, id)?;
        Ok((count, snapshot(brain, library)?))
    })
    .await
}

#[tauri::command]
async fn next_card(state: State<'_, Arc<Local>>) -> Reply<Option<DueCard>> {
    job(state, |_, library| library.next_card()).await
}

#[tauri::command]
async fn rate_card(
    state: State<'_, Arc<Local>>,
    id: i64,
    rating: u8,
) -> Reply<(Snapshot, Option<DueCard>)> {
    job(state, move |brain, library| {
        library.rate(id, rating)?;
        Ok((snapshot(brain, library)?, library.next_card()?))
    })
    .await
}

fn toggle(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("pet") else {
        return;
    };
    if window.is_visible().unwrap_or(false) {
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
                "Show / hide Learning Bot",
                true,
                None::<&str>,
            )?;
            let quit = MenuItem::with_id(app, "quit", "Quit Learning Bot", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Learning Bot")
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
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            status,
            download_brain,
            teach,
            delete_source,
            reset_library,
            ask,
            make_cards,
            next_card,
            rate_card
        ])
        .run(tauri::generate_context!())
        .expect("couldn't start Learning Bot");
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
