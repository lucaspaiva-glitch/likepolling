use std::{collections::BTreeMap, io, path::PathBuf};

use pocket_bot_bridge::Bridge;
use pocket_bot_core::{
    brand_book::{BrandBook, PartnerMemoryEntry},
    license::{LicenseError, LicenseStatus},
    persona::{PartnerCard, PersonaId},
    platform::FilePickerAdapter,
    voice::{TtsStatus, TtsSynthesisResult},
};
use pocket_bot_voice::service::{VoiceService, VoiceStatus};
use serde_json::Value;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

type Result<T> = std::result::Result<T, String>;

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
pub async fn voice_status(
    bridge: State<'_, Bridge>,
    voice: State<'_, VoiceService>,
) -> Result<VoiceStatus> {
    bridge.require_license()?;
    Ok(voice.status())
}

#[tauri::command]
pub async fn voice_prepare(
    bridge: State<'_, Bridge>,
    voice: State<'_, VoiceService>,
) -> Result<VoiceStatus> {
    bridge.require_license()?;
    Ok(voice.prepare())
}

#[tauri::command]
pub async fn voice_cancel_download(
    bridge: State<'_, Bridge>,
    voice: State<'_, VoiceService>,
) -> Result<()> {
    bridge.require_license()?;
    voice.cancel_download();
    Ok(())
}

#[tauri::command]
pub async fn voice_start(
    _app: AppHandle,
    bridge: State<'_, Bridge>,
    voice: State<'_, VoiceService>,
) -> Result<u64> {
    bridge.require_license()?;
    #[cfg(target_os = "android")]
    _app.state::<crate::android::AndroidHost>()
        .require_microphone()
        .await?;
    Ok(voice.start()?)
}

#[tauri::command]
pub async fn voice_cancel(voice: State<'_, VoiceService>, session: u64) -> Result<()> {
    voice.cancel(session);
    Ok(())
}

#[tauri::command]
pub async fn voice_stop(app: AppHandle, session: u64, locale: String) -> Result<String> {
    if let Err(err) = app.state::<Bridge>().require_license() {
        app.state::<VoiceService>().cancel(session);
        return Err(err);
    }
    tauri::async_runtime::spawn_blocking(move || app.state::<VoiceService>().stop(session, &locale))
        .await
        .map_err(|_| "transcribe")?
        .map_err(Into::into)
}
