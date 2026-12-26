use std::{
    io,
    path::{Path, PathBuf},
};

use zeroize::Zeroizing;

pub type LocalKey = Zeroizing<[u8; 32]>;

pub trait KeyStore: Send + Sync {
    fn load(&self, id: &str) -> io::Result<Option<LocalKey>>;
    fn store(&self, id: &str, key: &LocalKey) -> io::Result<()>;

    fn store_device_local(&self, id: &str, key: &LocalKey) -> io::Result<()> {
        self.store(id, key)
    }
}

pub trait TrashAdapter: Send + Sync {
    fn move_to_trash(&self, path: &Path) -> io::Result<()>;
}

pub trait FilePickerAdapter: Send + Sync {
    /// An empty list means that the user canceled.
    fn pick_files(&self) -> io::Result<Vec<PathBuf>>;
}

pub struct UnavailableTrash;

impl TrashAdapter for UnavailableTrash {
    fn move_to_trash(&self, _: &Path) -> io::Result<()> {
        Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "Trash is unavailable for this file",
        ))
    }
}

#[cfg(all(
    feature = "desktop-keyring",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
pub struct DesktopKeyStore {
    service: String,
}

#[cfg(all(
    feature = "desktop-keyring",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
impl DesktopKeyStore {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }
}

#[cfg(all(
    feature = "desktop-keyring",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
impl KeyStore for DesktopKeyStore {
    fn load(&self, id: &str) -> io::Result<Option<LocalKey>> {
        let entry = keyring::Entry::new(&self.service, id).map_err(io::Error::other)?;
        match entry.get_secret() {
            Ok(bytes) => {
                let bytes = Zeroizing::new(bytes);
                let mut key = Zeroizing::new([0; 32]);
                if bytes.len() != key.len() {
                    return Err(io::ErrorKind::InvalidData.into());
                }
                key.copy_from_slice(&bytes);
                Ok(Some(key))
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(io::Error::other(err)),
        }
    }

    fn store(&self, id: &str, key: &LocalKey) -> io::Result<()> {
        let entry = keyring::Entry::new(&self.service, id).map_err(io::Error::other)?;
        entry.set_secret(&key[..]).map_err(io::Error::other)
    }

    #[cfg(target_os = "windows")]
    fn store_device_local(&self, id: &str, key: &LocalKey) -> io::Result<()> {
        keyring::Entry::store_status()
            .as_ref()
            .map_err(|_| io::Error::other("System key store is unavailable"))?;
        let entry = keyring_core::Entry::new_with_modifiers(
            &self.service,
            id,
            &std::collections::HashMap::from([("persistence", "Local")]),
        )
        .map_err(io::Error::other)?;
        entry.set_secret(&key[..]).map_err(io::Error::other)
    }
}

#[cfg(all(
    feature = "desktop-trash",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
pub struct DesktopTrash;

#[cfg(all(
    feature = "desktop-trash",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
impl TrashAdapter for DesktopTrash {
    fn move_to_trash(&self, path: &Path) -> io::Result<()> {
        trash::delete(path).map_err(io::Error::other)
    }
}

#[cfg(any(test, feature = "test-adapters"))]
pub mod testing {
    use super::*;
    use std::{collections::HashMap, sync::Mutex};

    #[derive(Default)]
    pub struct MemoryKeyStore(Mutex<HashMap<String, LocalKey>>);

    impl KeyStore for MemoryKeyStore {
        fn load(&self, id: &str) -> io::Result<Option<LocalKey>> {
            Ok(self
                .0
                .lock()
                .map_err(|_| io::Error::other("key store unavailable"))?
                .get(id)
                .cloned())
        }

        fn store(&self, id: &str, key: &LocalKey) -> io::Result<()> {
            self.0
                .lock()
                .map_err(|_| io::Error::other("key store unavailable"))?
                .insert(id.to_owned(), key.clone());
            Ok(())
        }
    }

    pub struct FixedFilePicker(pub Vec<PathBuf>);

    impl FilePickerAdapter for FixedFilePicker {
        fn pick_files(&self) -> io::Result<Vec<PathBuf>> {
            Ok(self.0.clone())
        }
    }

    #[derive(Default)]
    pub struct RecordingTrash(Mutex<Vec<PathBuf>>);

    impl RecordingTrash {
        pub fn paths(&self) -> io::Result<Vec<PathBuf>> {
            Ok(self
                .0
                .lock()
                .map_err(|_| io::Error::other("trash unavailable"))?
                .clone())
        }
    }

    impl TrashAdapter for RecordingTrash {
        fn move_to_trash(&self, path: &Path) -> io::Result<()> {
            self.0
                .lock()
                .map_err(|_| io::Error::other("trash unavailable"))?
                .push(path.to_owned());
            Ok(())
        }
    }

    pub struct DirectoryTrash(pub PathBuf);

    impl TrashAdapter for DirectoryTrash {
        fn move_to_trash(&self, path: &Path) -> io::Result<()> {
            let name = path.file_name().ok_or(io::ErrorKind::InvalidInput)?;
            renamest::rename_exclusive(path, self.0.join(name))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{testing::*, *};

    #[test]
    fn portable_adapters_keep_user_files_and_handle_empty_state() {
        let keys = MemoryKeyStore::default();
        assert!(keys.load("book").unwrap().is_none());
        keys.store("book", &Zeroizing::new([2; 32])).unwrap();
        assert_eq!(*keys.load("book").unwrap().unwrap(), [2; 32]);
        assert!(FixedFilePicker(vec![]).pick_files().unwrap().is_empty());
        assert_eq!(
            UnavailableTrash
                .move_to_trash(Path::new("file"))
                .unwrap_err()
                .kind(),
            io::ErrorKind::Unsupported
        );
    }
}
