use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::mpsc::{self, RecvTimeoutError},
    thread,
    time::Duration,
};

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};

/// Reports files that newly arrive at the top level of the watched folders.
/// Watching stops when this is dropped.
pub struct FolderWatch {
    _watcher: RecommendedWatcher,
}

impl FolderWatch {
    pub fn start(
        folders: &[PathBuf],
        quiet: Duration,
        arrived: impl Fn(Vec<PathBuf>) + Send + 'static,
    ) -> Result<Self, String> {
        let failed = |_| "Could not watch those folders.".to_string();
        let (send, receive) = mpsc::channel();
        let mut watcher = notify::recommended_watcher(send).map_err(failed)?;
        let mut seen = HashSet::new();
        let mut roots = vec![];
        for folder in folders {
            let Ok(folder) = folder.canonicalize() else {
                continue;
            };
            watcher
                .watch(&folder, RecursiveMode::NonRecursive)
                .map_err(failed)?;
            if let Ok(entries) = fs::read_dir(&folder) {
                seen.extend(entries.flatten().map(|entry| entry.path()));
            }
            roots.push(folder);
        }
        if roots.is_empty() {
            return Err("Could not watch those folders.".into());
        }
        thread::spawn(move || {
            let mut pending = HashSet::new();
            loop {
                match receive.recv_timeout(quiet) {
                    Ok(Ok(event)) => {
                        if matches!(event.kind, EventKind::Create(_) | EventKind::Modify(_)) {
                            pending.extend(event.paths);
                        }
                    }
                    Ok(Err(_)) => {}
                    Err(RecvTimeoutError::Timeout) => {
                        let mut files: Vec<PathBuf> = pending
                            .drain()
                            .filter(|path| {
                                is_new_arrival(path, &roots) && seen.insert(path.clone())
                            })
                            .collect();
                        if !files.is_empty() {
                            files.sort();
                            arrived(files);
                        }
                    }
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            }
        });
        Ok(Self { _watcher: watcher })
    }
}

fn is_new_arrival(path: &Path, roots: &[PathBuf]) -> bool {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let partial = ["crdownload", "part", "partial", "tmp", "download"]
        .iter()
        .any(|extension| path.extension().is_some_and(|found| found == *extension));
    !partial
        && !name.starts_with(['.', '~'])
        && !name.starts_with("Pocket Bot ")
        && path
            .parent()
            .is_some_and(|parent| roots.iter().any(|root| root == parent))
        && fs::symlink_metadata(path).is_ok_and(|meta| meta.is_file() && meta.len() > 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_only_new_finished_files_once() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("old.txt"), "old").unwrap();
        let (send, receive) = mpsc::channel();
        let watch = FolderWatch::start(
            &[dir.path().into()],
            Duration::from_millis(200),
            move |files| send.send(files).unwrap(),
        )
        .unwrap();
        fs::write(dir.path().join("old.txt"), "edited").unwrap();
        fs::write(dir.path().join("video.mp4.crdownload"), "half").unwrap();
        fs::write(dir.path().join("new.txt"), "new").unwrap();
        let files = receive.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(files, [dir.path().canonicalize().unwrap().join("new.txt")]);
        fs::write(dir.path().join("new.txt"), "again").unwrap();
        assert!(receive.recv_timeout(Duration::from_millis(600)).is_err());
        drop(watch);
    }
}
