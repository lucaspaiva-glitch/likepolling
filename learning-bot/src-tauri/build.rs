fn main() {
    let commands = tauri_build::AppManifest::new().commands(&[
        "status",
        "picker_directory",
        "default_export_directory",
        "download_brain",
        "teach",
        "scan_drop",
        "organize_library",
        "move_source",
        "preview_disk_plan",
        "apply_disk_plan",
        "undo_disk_export",
        "create_output",
        "delete_source",
        "ask",
        "prepare_voice",
        "start_voice",
        "voice_samples",
        "stop_voice",
        "speak_voice",
        "open_section",
        "live_section",
        "decision_rankings",
        "open_link",
        "open_folder",
        "open_output",
        "open_sample",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("couldn’t build Pocket Bot capabilities");
}
