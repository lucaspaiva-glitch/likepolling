fn main() {
    let commands = tauri_build::AppManifest::new().commands(&[
        "status",
        "picker_directory",
        "download_brain",
        "teach",
        "delete_source",
        "ask",
        "prepare_voice",
        "start_voice",
        "voice_samples",
        "stop_voice",
        "speak_voice",
        "open_section",
        "live_section",
        "open_link",
        "open_sample",
        "shape_orb_window",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("couldn’t build Pocket Bot capabilities");
}
