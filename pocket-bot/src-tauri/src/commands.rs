use std::{collections::BTreeMap, io, path::PathBuf};

#[cfg(desktop)]
use pocket_bot_bridge::FolderWatch;
use pocket_bot_bridge::{Bridge, DropPlan, JobResult};
use pocket_bot_core::{
    brand_book::{BrandBook, BrandFact, PartnerMemoryEntry},
    license::{LicenseError, LicenseStatus},
    persona::{PartnerCard, PersonaId},
    platform::FilePickerAdapter,
    voice::{TtsStatus, TtsSynthesisResult},
};
use serde_json::Value;
#[cfg(desktop)]
use std::{sync::Mutex, time::Duration};
#[cfg(desktop)]
use tauri::Emitter;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

type Result<T> = std::result::Result<T, String>;

#[cfg(desktop)]
#[derive(Default)]
pub struct Watching(Mutex<Option<FolderWatch>>);

fn with_file_dialog<T>(
    app: &AppHandle,
    show: impl FnOnce(tauri_plugin_dialog::FileDialogBuilder<tauri::Wry>) -> T,
) -> Result<T> {
    let dialog = app.dialog().file();
    #[cfg(target_os = "windows")]
    {
        static PICKER: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _lock = PICKER
            .try_lock()
            .map_err(|_| "The file picker is already open.")?;
        let window = app
            .get_webview_window("main")
            .ok_or("The Pocket Bot window is unavailable.")?;
        let was_on_top = window
            .is_always_on_top()
            .map_err(|_| "Could not check the window position.")?;
        struct RestoreTopmost(tauri::WebviewWindow);
        impl Drop for RestoreTopmost {
            fn drop(&mut self) {
                let _ = self.0.set_always_on_top(true);
            }
        }
        let _restore = if was_on_top {
            window
                .set_always_on_top(false)
                .map_err(|_| "Could not bring the file picker forward.")?;
            Some(RestoreTopmost(window.clone()))
        } else {
            None
        };
        Ok(show(dialog.set_parent(&window)))
    }
    #[cfg(not(target_os = "windows"))]
    Ok(show(dialog))
}

struct NativeFiles<'a>(&'a AppHandle);

impl FilePickerAdapter for NativeFiles<'_> {
    fn pick_files(&self) -> io::Result<Vec<PathBuf>> {
        Ok(
            with_file_dialog(self.0, |dialog| dialog.blocking_pick_files())
                .map_err(io::Error::other)?
                .unwrap_or_default()
                .into_iter()
                .filter_map(|file| file.into_path().ok())
                .collect(),
        )
    }
}

#[tauri::command]
pub async fn license_status(
    state: State<'_, Bridge>,
) -> std::result::Result<LicenseStatus, LicenseError> {
    state.license_status()
}

#[tauri::command]
pub async fn license_activate(
    state: State<'_, Bridge>,
    key: String,
) -> std::result::Result<LicenseStatus, LicenseError> {
    state.license_activate(&key).await
}

#[tauri::command]
pub async fn submit_issue_report(
    app: AppHandle,
    state: State<'_, Bridge>,
    locale: String,
    category: String,
    note: String,
) -> Result<&'static str> {
    state.require_license()?;
    let version = app.package_info().version.to_string();
    Ok(pocket_bot_core::net::submit_issue_report(&version, &locale, &category, &note).await)
}

#[tauri::command]
pub async fn pick_sources(app: AppHandle) -> Result<Vec<PathBuf>> {
    app.state::<Bridge>().require_license()?;
    let paths = NativeFiles(&app)
        .pick_files()
        .map_err(|_| "The file picker is unavailable.")?;
    app.state::<Bridge>().grant_files(paths)
}

#[tauri::command]
pub async fn pick_source_folder(app: AppHandle) -> Result<Option<PathBuf>> {
    app.state::<Bridge>().require_license()?;
    #[cfg(desktop)]
    if let Some(FilePath::Path(path)) =
        with_file_dialog(&app, |dialog| dialog.blocking_pick_folder())?
    {
        return app.state::<Bridge>().grant_folder(&path).map(Some);
    }
    Ok(None)
}

#[tauri::command]
pub async fn pick_brain(app: AppHandle) -> Result<bool> {
    app.state::<Bridge>().require_license()?;
    let file = with_file_dialog(&app, |dialog| {
        dialog
            .add_filter("Offline Like Polling brain", &["sqlite", "sqlite3", "db"])
            .blocking_pick_file()
    })?;
    if let Some(FilePath::Path(path)) = file {
        app.state::<Bridge>().select_brain(&path)?;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn brand_book_save(
    state: State<'_, Bridge>,
    workspace: Value,
    books: BTreeMap<String, BrandBook>,
) -> Result<()> {
    state.require_license()?;
    state.brand_book_save(&workspace, &books)
}

#[tauri::command]
pub async fn brand_book_load(state: State<'_, Bridge>) -> Result<Option<Value>> {
    state.require_license()?;
    state.brand_book_load()
}

#[tauri::command]
pub fn personas_list(state: State<'_, Bridge>) -> Vec<PartnerCard> {
    state.personas_list()
}

#[tauri::command]
pub async fn persona_get(state: State<'_, Bridge>) -> Result<PersonaId> {
    state.require_license()?;
    state.persona_get()
}

#[tauri::command]
pub async fn persona_set(state: State<'_, Bridge>, persona: PersonaId) -> Result<PersonaId> {
    state.require_license()?;
    state.persona_set(persona)
}

#[tauri::command]
pub async fn partner_memory_list(state: State<'_, Bridge>) -> Result<Vec<PartnerMemoryEntry>> {
    state.require_license()?;
    state.partner_memory_list()
}

#[tauri::command]
pub async fn partner_memory_upsert(
    state: State<'_, Bridge>,
    entry: PartnerMemoryEntry,
) -> Result<PartnerMemoryEntry> {
    state.require_license()?;
    state.partner_memory_upsert(entry)
}

#[tauri::command]
pub async fn partner_memory_delete(state: State<'_, Bridge>, id: String) -> Result<bool> {
    state.require_license()?;
    state.partner_memory_delete(&id)
}

#[tauri::command]
pub async fn tts_status(state: State<'_, Bridge>) -> Result<TtsStatus> {
    state.require_license()?;
    Ok(state.tts_status())
}

#[tauri::command]
pub async fn tts_set_enabled(app: AppHandle, enabled: bool) -> Result<TtsStatus> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Bridge>();
        state.require_license()?;
        state.tts_set_enabled(enabled)
    })
    .await
    .map_err(|_| "Could not prepare spoken voice.")?
}

#[tauri::command]
pub async fn tts_speak(app: AppHandle, text: String) -> Result<Option<TtsSynthesisResult>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Bridge>();
        state.require_license()?;
        state.tts_speak(&text)
    })
    .await
    .map_err(|_| "Could not play that reply.")?
}

#[tauri::command]
pub fn tts_stop(state: State<'_, Bridge>) {
    state.tts_stop();
}

#[tauri::command]
pub async fn brand_book_export_md(
    state: State<'_, Bridge>,
    name: String,
    kind: String,
    book: BrandBook,
    enterprise: bool,
    rendered: Option<String>,
) -> Result<String> {
    state.require_license()?;
    state.brand_book_export_md(&name, &kind, &book, enterprise, rendered)
}

#[tauri::command]
pub async fn save_markdown(
    state: State<'_, Bridge>,
    name: String,
    kind: String,
    text: String,
) -> Result<String> {
    state.require_license()?;
    state.save_markdown(&name, &kind, &text)
}

#[tauri::command]
pub async fn ingest_paths(
    state: State<'_, Bridge>,
    paths: Vec<PathBuf>,
) -> Result<Vec<pocket_bot_bridge::IntakeItem>> {
    state.require_license()?;
    state.ingest_paths(&paths)
}

#[tauri::command]
pub async fn read_pdf(state: State<'_, Bridge>, path: PathBuf) -> Result<tauri::ipc::Response> {
    state.require_license()?;
    state.read_pdf(&path).map(tauri::ipc::Response::new)
}

#[tauri::command]
pub async fn read_audio(state: State<'_, Bridge>, path: PathBuf) -> Result<tauri::ipc::Response> {
    state.require_license()?;
    state.read_audio(&path).map(tauri::ipc::Response::new)
}

#[tauri::command]
pub async fn organize_preview(state: State<'_, Bridge>, root: PathBuf) -> Result<Value> {
    state.require_license()?;
    state.organize_preview(&root)
}

#[tauri::command]
pub async fn organize_apply(state: State<'_, Bridge>, root: PathBuf) -> Result<usize> {
    state.require_license()?;
    state.organize_apply(&root)
}

#[tauri::command]
pub async fn organize_undo(state: State<'_, Bridge>, root: PathBuf) -> Result<usize> {
    state.require_license()?;
    state.organize_undo(&root)
}

#[tauri::command]
pub async fn organize_trash(state: State<'_, Bridge>, root: PathBuf, path: PathBuf) -> Result<()> {
    state.require_license()?;
    state.organize_trash(&root, &path)
}

#[tauri::command]
pub async fn brain_status(state: State<'_, Bridge>) -> Result<Value> {
    state.require_license()?;
    queue_brain_refresh(&state);
    state.brain_status()
}

fn queue_brain_refresh(bridge: &Bridge) {
    if let Some(path) = bridge.claim_brain_refresh() {
        tauri::async_runtime::spawn(async move {
            let apply = pocket_bot_core::brain::refresh::fetch_deltas().await;
            tauri::async_runtime::spawn_blocking(move || apply(path));
        });
    }
}

#[tauri::command]
pub async fn brain_query(
    state: State<'_, Bridge>,
    query: String,
    domain: Option<String>,
    country: Option<String>,
    dataset: Option<String>,
) -> Result<Value> {
    state.require_license()?;
    queue_brain_refresh(&state);
    state.brain_query(
        &query,
        domain.as_deref(),
        country.as_deref(),
        dataset.as_deref(),
    )
}

#[tauri::command]
pub async fn net_fetch_v1(state: State<'_, Bridge>, endpoint: String) -> Result<Value> {
    state.require_license()?;
    pocket_bot_bridge::net_fetch_v1(&endpoint).await
}

#[tauri::command]
pub async fn drop_plan(state: State<'_, Bridge>, paths: Vec<PathBuf>) -> Result<DropPlan> {
    state.require_license()?;
    state.drop_plan(&paths)
}

#[tauri::command]
pub async fn job_run(
    state: State<'_, Bridge>,
    paths: Vec<PathBuf>,
    action: String,
    columns: Vec<String>,
    folder: Option<PathBuf>,
    locale: Option<String>,
) -> Result<JobResult> {
    state.require_license()?;
    state.job_run_localized(
        &paths,
        &action,
        &columns,
        folder.as_deref(),
        locale.as_deref().unwrap_or("en"),
    )
}

#[tauri::command]
pub async fn job_undo(state: State<'_, Bridge>, job: i64) -> Result<usize> {
    state.require_license()?;
    state.job_undo(job)
}

#[tauri::command]
pub async fn job_latest(state: State<'_, Bridge>) -> Result<Option<(i64, PathBuf)>> {
    state.require_license()?;
    state.job_latest()
}

#[tauri::command]
pub async fn open_job_folder(state: State<'_, Bridge>, job: i64) -> Result<()> {
    state.require_license()?;
    let folder = state.job_folder(job)?;
    #[cfg(desktop)]
    {
        let opener = if cfg!(target_os = "windows") {
            "explorer"
        } else if cfg!(target_os = "macos") {
            "open"
        } else {
            "xdg-open"
        };
        std::process::Command::new(opener)
            .arg(folder)
            .spawn()
            .map(|_| ())
            .map_err(|_| "Could not open that folder.".into())
    }
    #[cfg(mobile)]
    {
        let _ = folder;
        Err("Folders cannot be opened on this device.".into())
    }
}

#[tauri::command]
pub async fn brand_memory(
    state: State<'_, Bridge>,
    facts: Vec<BrandFact>,
) -> Result<Vec<BrandFact>> {
    state.require_license()?;
    state.brand_memory(&facts)
}

/// Watches Downloads and Desktop until the app closes.
#[tauri::command]
pub async fn watch_folders(app: AppHandle) -> Result<()> {
    app.state::<Bridge>().require_license()?;
    #[cfg(desktop)]
    {
        let folders: Vec<_> = [app.path().download_dir(), app.path().desktop_dir()]
            .into_iter()
            .filter_map(std::result::Result::ok)
            .collect();
        let handle = app.clone();
        let watch = FolderWatch::start(&folders, Duration::from_secs(2), move |files| {
            if let Ok(paths) = handle.state::<Bridge>().grant_drop(files) {
                let _ = handle.emit_to("main", "pocket-bot-watched", paths);
            }
        })?;
        *app.state::<Watching>()
            .0
            .lock()
            .map_err(|_| "Could not watch those folders.")? = Some(watch);
        Ok(())
    }
    #[cfg(mobile)]
    Err("Folder watching is unavailable on this device.".into())
}
