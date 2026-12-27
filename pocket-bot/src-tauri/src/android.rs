#[cfg(target_os = "android")]
use pocket_bot_core::platform::KeyStore;
use pocket_bot_core::platform::LocalKey;
use serde::Deserialize;
#[cfg(target_os = "android")]
use serde_json::json;
#[cfg(target_os = "android")]
use std::{
    io,
    path::{Path, PathBuf},
};
#[cfg(target_os = "android")]
use tauri::{
    Manager, Wry,
    plugin::{Builder, PluginHandle, TauriPlugin},
};

#[derive(Deserialize)]
struct StoredKey {
    key: Option<[u8; 32]>,
}

impl StoredKey {
    fn into_local(self) -> Option<LocalKey> {
        self.key.map(LocalKey::new)
    }
}

#[cfg(target_os = "android")]
pub struct AndroidHost(PluginHandle<Wry>);

#[cfg(target_os = "android")]
pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("pocket-bot-android")
        .setup(|app, api| {
            app.manage(AndroidHost(api.register_android_plugin(
                "com.likepolling.pocketbot.mobile",
                "PocketBotPlugin",
            )?));
            Ok(())
        })
        .build()
}

#[cfg(target_os = "android")]
impl AndroidHost {
    pub fn key_store(&self) -> AndroidKeyStore {
        AndroidKeyStore(self.0.clone())
    }

    pub fn install_brain(&self, directory: &Path) -> io::Result<PathBuf> {
        #[derive(Deserialize)]
        struct InstalledBrain {
            path: PathBuf,
        }
        self.0
            .run_mobile_plugin::<InstalledBrain>("installBrain", json!({ "directory": directory }))
            .map(|brain| brain.path)
            .map_err(io::Error::other)
    }

    pub async fn open_apk(&self, url: &str) -> Result<(), String> {
        self.0
            .run_mobile_plugin_async::<serde_json::Value>("openApk", json!({ "url": url }))
            .await
            .map(|_| ())
            .map_err(|err| err.to_string())
    }

    pub async fn require_microphone(&self) -> Result<(), String> {
        #[derive(Deserialize)]
        struct MicrophonePermission {
            granted: bool,
        }
        let permission = self
            .0
            .run_mobile_plugin_async::<MicrophonePermission>("requestMicrophone", json!({}))
            .await
            .map_err(|_| "microphone")?;
        if permission.granted {
            Ok(())
        } else {
            Err("microphone".into())
        }
    }
}

#[cfg(target_os = "android")]
pub struct AndroidKeyStore(PluginHandle<Wry>);

#[cfg(target_os = "android")]
impl KeyStore for AndroidKeyStore {
    fn load(&self, id: &str) -> io::Result<Option<LocalKey>> {
        self.0
            .run_mobile_plugin::<StoredKey>("loadKey", json!({ "id": id }))
            .map(StoredKey::into_local)
            .map_err(io::Error::other)
    }

    fn store(&self, id: &str, key: &LocalKey) -> io::Result<()> {
        self.0
            .run_mobile_plugin::<serde_json::Value>(
                "storeKey",
                json!({ "id": id, "key": &key[..] }),
            )
            .map(|_| ())
            .map_err(io::Error::other)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{from_value, json};

    #[test]
    fn key_store_bridge_accepts_exactly_one_key_or_no_entry() {
        assert!(
            from_value::<StoredKey>(json!({}))
                .unwrap()
                .into_local()
                .is_none()
        );
        let stored = from_value::<StoredKey>(json!({"key": vec![255; 32]})).unwrap();
        assert_eq!(*stored.into_local().unwrap(), [255; 32]);
        assert!(from_value::<StoredKey>(json!({"key": [255]})).is_err());
        assert!(from_value::<StoredKey>(json!({"key": vec![256; 32]})).is_err());
    }
}
