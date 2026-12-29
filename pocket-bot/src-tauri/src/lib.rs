#[cfg(any(target_os = "android", test))]
mod android;
#[cfg(any(target_os = "android", test))]
mod android_update;
mod commands;
mod updater;

use pocket_bot_bridge::Bridge;
use pocket_bot_core::persona::PersonaId;
#[cfg(target_os = "android")]
use pocket_bot_core::platform::UnavailableTrash;
#[cfg(desktop)]
use pocket_bot_core::platform::{DesktopKeyStore, DesktopTrash};
#[cfg(all(mobile, not(target_os = "android")))]
use pocket_bot_core::platform::{KeyStore, LocalKey, UnavailableTrash};
#[cfg(all(mobile, not(target_os = "android")))]
use std::io;
use tauri::{DragDropEvent, Emitter, Manager, WindowEvent};

#[cfg(all(mobile, not(target_os = "android")))]
struct MobileKeyStore;

#[cfg(all(mobile, not(target_os = "android")))]
impl KeyStore for MobileKeyStore {
    fn load(&self, _: &str) -> io::Result<Option<LocalKey>> {
        Err(io::ErrorKind::Unsupported.into())
    }

    fn store(&self, _: &str, _: &LocalKey) -> io::Result<()> {
        Err(io::ErrorKind::Unsupported.into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::PendingUpdate::default());
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(android::plugin())
        .manage(updater::PendingUpdate::default());
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri::plugin::Builder::<_, ()>::new("local-navigation")
                .on_navigation(|_, url| {
                    matches!(
                        (url.scheme(), url.host_str()),
                        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
                    )
                })
                .build(),
        )
        .setup(|app| {
            let edition = PersonaId::locked_edition().edition_profile();
            if app.config().identifier != edition.bundle_identifier {
                return Err(std::io::Error::other(
                    "Pocket Bot's bundle does not match its locked edition.",
                )
                .into());
            }
            #[cfg(not(target_os = "android"))]
            if let Some(window) = app.get_webview_window("main") {
                window.set_title(edition.window_title)?;
            }
            let data = app.path().app_local_data_dir()?;
            #[cfg(not(target_os = "android"))]
            let resources = app
                .path()
                .resource_dir()
                .ok()
                .map(|dir| dir.join("pocket-brain.sqlite"));
            #[cfg(desktop)]
            let (keys, trash, downloads) = (
                Box::new(DesktopKeyStore::new(edition.bundle_identifier)),
                Box::new(DesktopTrash),
                app.path().download_dir().ok(),
            );
            #[cfg(target_os = "android")]
            let host = app.state::<android::AndroidHost>();
            #[cfg(target_os = "android")]
            let resources = Some(host.install_brain(&app.path().app_data_dir()?)?);
            #[cfg(target_os = "android")]
            let (keys, trash, downloads) =
                (Box::new(host.key_store()), Box::new(UnavailableTrash), None);
            #[cfg(all(mobile, not(target_os = "android")))]
            let (keys, trash, downloads) =
                (Box::new(MobileKeyStore), Box::new(UnavailableTrash), None);
            #[cfg(desktop)]
            app.manage(commands::Watching::default());
            app.manage(
                Bridge::new(data, resources, downloads, keys, trash)
                    .map_err(std::io::Error::other)?,
            );
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                if let Some(bridge) = window.try_state::<Bridge>() {
                    if bridge.require_license().is_err() {
                        return;
                    }
                    if let Ok(paths) = bridge.grant_drop(paths.iter().cloned()) {
                        let _ = window.emit_to(window.label(), "pocket-bot-files", paths);
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::license_status,
            commands::license_activate,
            commands::submit_issue_report,
            commands::pick_sources,
            commands::pick_source_folder,
            commands::pick_brain,
            commands::brand_book_save,
            commands::brand_book_load,
            commands::brand_book_export_md,
            commands::personas_list,
            commands::persona_get,
            commands::persona_set,
            commands::partner_memory_list,
            commands::partner_memory_upsert,
            commands::partner_memory_delete,
            commands::tts_status,
            commands::tts_set_enabled,
            commands::tts_speak,
            commands::tts_stop,
            commands::save_markdown,
            commands::ingest_paths,
            commands::read_pdf,
            commands::read_audio,
            commands::organize_preview,
            commands::organize_apply,
            commands::organize_undo,
            commands::organize_trash,
            commands::brain_status,
            commands::brain_query,
            commands::net_fetch_v1,
            commands::drop_plan,
            commands::job_run,
            commands::job_undo,
            commands::job_latest,
            commands::open_job_folder,
            commands::brand_memory,
            commands::watch_folders,
            updater::updater_check,
            updater::updater_install,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Pocket Bot");
}
