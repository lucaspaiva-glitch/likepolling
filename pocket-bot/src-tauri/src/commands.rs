use std::{collections::BTreeMap, io, path::PathBuf};

use pocket_bot_bridge::Bridge;
use pocket_bot_core::{brand_book::BrandBook, platform::FilePickerAdapter};
use serde_json::Value;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

type Result<T> = std::result::Result<T, String>;

struct NativeFiles<'a>(&'a AppHandle);

impl FilePickerAdapter for NativeFiles<'_> {
    fn pick_files(&self) -> io::Result<Vec<PathBuf>> {
        Ok(self
            .0
            .dialog()
            .file()
            .blocking_pick_files()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|file| file.into_path().ok())
            .collect())
    }
}

#[tauri::command]
pub async fn pick_sources(app: AppHandle) -> Result<Vec<PathBuf>> {
    let paths = NativeFiles(&app)
        .pick_files()
        .map_err(|_| "The file picker is unavailable.")?;
    app.state::<Bridge>().grant_files(paths)
}

#[tauri::command]
pub async fn pick_source_folder(app: AppHandle) -> Result<Option<PathBuf>> {
    #[cfg(desktop)]
    if let Some(FilePath::Path(path)) = app.dialog().file().blocking_pick_folder() {
        return app.state::<Bridge>().grant_folder(&path).map(Some);
    }
    #[cfg(mobile)]
    let _ = app;
    Ok(None)
}

#[tauri::command]
pub async fn pick_brain(app: AppHandle) -> Result<bool> {
    let file = app
        .dialog()
        .file()
        .add_filter("Offline Like Polling brain", &["sqlite", "sqlite3", "db"])
        .blocking_pick_file();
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
    state.brand_book_save(&workspace, &books)
}

#[tauri::command]
pub async fn brand_book_load(state: State<'_, Bridge>) -> Result<Option<Value>> {
    state.brand_book_load()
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
    state.brand_book_export_md(&name, &kind, &book, enterprise, rendered)
}

#[tauri::command]
pub async fn save_markdown(
    state: State<'_, Bridge>,
    name: String,
    kind: String,
    text: String,
) -> Result<String> {
    state.save_markdown(&name, &kind, &text)
}

#[tauri::command]
pub async fn ingest_paths(
    state: State<'_, Bridge>,
    paths: Vec<PathBuf>,
) -> Result<Vec<pocket_bot_bridge::IntakeItem>> {
    state.ingest_paths(&paths)
}

#[tauri::command]
pub async fn read_pdf(state: State<'_, Bridge>, path: PathBuf) -> Result<tauri::ipc::Response> {
    state.read_pdf(&path).map(tauri::ipc::Response::new)
}

#[tauri::command]
pub async fn organize_preview(state: State<'_, Bridge>, root: PathBuf) -> Result<Value> {
    state.organize_preview(&root)
}

#[tauri::command]
pub async fn organize_apply(state: State<'_, Bridge>, root: PathBuf) -> Result<usize> {
    state.organize_apply(&root)
}

#[tauri::command]
pub async fn organize_undo(state: State<'_, Bridge>, root: PathBuf) -> Result<usize> {
    state.organize_undo(&root)
}

#[tauri::command]
pub async fn organize_trash(state: State<'_, Bridge>, root: PathBuf, path: PathBuf) -> Result<()> {
    state.organize_trash(&root, &path)
}

#[tauri::command]
pub async fn brain_status(state: State<'_, Bridge>) -> Result<Value> {
    state.brain_status()
}

#[tauri::command]
pub async fn brain_query(
    state: State<'_, Bridge>,
    query: String,
    domain: Option<String>,
    country: Option<String>,
    dataset: Option<String>,
) -> Result<Value> {
    state.brain_query(
        &query,
        domain.as_deref(),
        country.as_deref(),
        dataset.as_deref(),
    )
}

#[tauri::command]
pub async fn net_fetch_v1(endpoint: String) -> Result<Value> {
    pocket_bot_bridge::net_fetch_v1(&endpoint).await
}

#[tauri::command]
pub fn voice_status() -> Value {
    pocket_bot_bridge::voice_status()
}
