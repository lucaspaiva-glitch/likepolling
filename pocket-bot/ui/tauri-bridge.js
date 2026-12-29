(() => {
  const core = window.__TAURI__?.core;
  const available = typeof core?.invoke === 'function';
  const commands = [
    'license_status', 'license_activate', 'submit_issue_report',
    'brand_book_save', 'brand_book_load', 'brand_book_export_md',
    'personas_list', 'persona_get', 'persona_set',
    'partner_memory_list', 'partner_memory_upsert', 'partner_memory_delete',
    'tts_status', 'tts_set_enabled', 'tts_speak', 'tts_stop',
    'ingest_paths', 'organize_preview', 'organize_apply', 'organize_undo',
    'organize_trash', 'brain_query', 'brain_status', 'net_fetch_v1',
    'drop_plan', 'job_run', 'job_undo', 'job_latest', 'open_job_folder', 'brand_memory', 'watch_folders',
    'pick_sources', 'pick_source_folder', 'pick_brain', 'read_pdf', 'read_audio', 'save_markdown',
    'updater_check', 'updater_install'
  ];
  const bridge = { available };
  for (const command of commands) {
    bridge[command] = async (args = {}, fallback = () => undefined) =>
      available ? core.invoke(command, args) : fallback();
  }
  bridge.onFiles = async callback => {
    if (available) await window.__TAURI__?.event?.listen('pocket-bot-files', event => callback(event.payload));
  };
  bridge.onWatched = async callback => {
    if (available) await window.__TAURI__?.event?.listen('pocket-bot-watched', event => callback(event.payload));
  };
  bridge.onUpdateProgress = async callback => {
    if (available) return window.__TAURI__?.event?.listen('pocket-bot-update-progress', event => callback(event.payload));
  };
  if (available) {
    document.documentElement.classList.add('pocket-native');
    document.documentElement.classList.add('pocket-locked');
  }
  window.pocketBridge = Object.freeze(bridge);
})();
