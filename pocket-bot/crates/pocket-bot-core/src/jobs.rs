use std::{
    fs::{self, File},
    io::{self, Write},
    path::{Path, PathBuf},
};

use rusqlite::{Connection, params};
use thiserror::Error;

pub const TRASH_DIR: &str = ".pocketbot-trash";

#[derive(Debug, Error)]
pub enum JobError {
    #[error("File operation failed: {0}")]
    Io(#[from] io::Error),
    #[error("Undo log failed: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("A file changed or its place is taken. Nothing was overwritten.")]
    Conflict,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Step {
    Copy { from: PathBuf, to: PathBuf },
    Move { from: PathBuf, to: PathBuf },
    SetAside { from: PathBuf },
    Create { to: PathBuf, contents: String },
    CreateBytes { to: PathBuf, contents: Vec<u8> },
}

struct Entry {
    id: i64,
    kind: String,
    source: PathBuf,
    destination: PathBuf,
    digest: String,
}

pub struct UndoLog {
    db: Connection,
}

impl UndoLog {
    pub fn open(path: &Path) -> Result<Self, JobError> {
        let db = Connection::open(path)?;
        db.execute_batch(
            "PRAGMA synchronous=FULL;
             CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, folder TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS undo_log(
               id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id),
               kind TEXT NOT NULL CHECK(kind IN ('mkdir','move','set_aside','create')),
               source TEXT NOT NULL, destination TEXT NOT NULL, digest TEXT NOT NULL,
               undone INTEGER NOT NULL DEFAULT 0
             );",
        )?;
        Ok(Self { db })
    }

    /// Runs every step or none: a failure undoes the steps already taken.
    pub fn run(&self, folder: &Path, steps: &[Step]) -> Result<i64, JobError> {
        self.db
            .execute("INSERT INTO jobs(folder) VALUES (?1)", [text(folder)?])?;
        let job = self.db.last_insert_rowid();
        for step in steps {
            if let Err(error) = self.apply(job, step) {
                self.undo(job)?;
                return Err(error);
            }
        }
        Ok(job)
    }

    pub fn folder(&self, job: i64) -> Result<PathBuf, JobError> {
        Ok(self
            .db
            .query_row("SELECT folder FROM jobs WHERE id=?1", [job], |row| {
                row.get::<_, String>(0)
            })?
            .into())
    }

    pub fn output_folder(&self, job: i64) -> Result<PathBuf, JobError> {
        let root = self.folder(job)?;
        let first: Option<String> = self.db.query_row(
            "SELECT MIN(destination) FROM undo_log WHERE job_id=?1 AND kind='create' AND undone=0",
            [job],
            |row| row.get(0),
        )?;
        Ok(first
            .as_deref()
            .map(Path::new)
            .and_then(Path::parent)
            .filter(|path| path.starts_with(&root) && path.is_dir())
            .map(Path::to_path_buf)
            .unwrap_or(root))
    }

    fn apply(&self, job: i64, step: &Step) -> Result<(), JobError> {
        match step {
            Step::Copy { from, to } => {
                let hash = digest(from)?;
                let mut source = File::open(from)?;
                self.create_file(job, to, &hash, |file| {
                    let mut hasher = blake3::Hasher::new();
                    let mut buffer = [0; 64 * 1024];
                    loop {
                        let n = std::io::Read::read(&mut source, &mut buffer)?;
                        if n == 0 {
                            break;
                        }
                        hasher.update(&buffer[..n]);
                        file.write_all(&buffer[..n])?;
                    }
                    if hasher.finalize().to_hex().as_str() != hash {
                        return Err(JobError::Conflict);
                    }
                    Ok(())
                })?;
            }
            Step::Move { from, to } => {
                self.make_dirs(job, parent(to)?)?;
                self.record(job, "move", from, to, &digest(from)?)?;
                renamest::rename_exclusive(from, to)?;
            }
            Step::SetAside { from } => {
                let to = trash_path(job, from)?;
                self.make_dirs(job, parent(&to)?)?;
                self.record(job, "set_aside", from, &to, &digest(from)?)?;
                renamest::rename_exclusive(from, &to)?;
            }
            Step::Create { to, contents } => self.create(job, to, contents.as_bytes())?,
            Step::CreateBytes { to, contents } => self.create(job, to, contents)?,
        }
        Ok(())
    }

    fn create(&self, job: i64, to: &Path, bytes: &[u8]) -> Result<(), JobError> {
        self.create_file(job, to, blake3::hash(bytes).to_hex().as_str(), |file| {
            Ok(file.write_all(bytes)?)
        })
    }

    fn create_file(
        &self,
        job: i64,
        to: &Path,
        hash: &str,
        write: impl FnOnce(&mut File) -> Result<(), JobError>,
    ) -> Result<(), JobError> {
        self.make_dirs(job, parent(to)?)?;
        let mut file = File::options().write(true).create_new(true).open(to)?;
        if let Err(error) = self.record(job, "create", to, to, hash).and_then(|()| {
            write(&mut file)?;
            file.sync_all()?;
            Ok(())
        }) {
            drop(file);
            self.aside_created(job, to)?;
            return Err(error);
        }
        Ok(())
    }

    fn aside_created(&self, job: i64, path: &Path) -> Result<(), JobError> {
        let folder = self.folder(job)?;
        let to = match path.strip_prefix(&folder) {
            Ok(relative) => folder.join(TRASH_DIR).join(job.to_string()).join(relative),
            Err(_) => trash_path(job, path)?,
        };
        fs::create_dir_all(parent(&to)?)?;
        renamest::rename_exclusive(path, &to)?;
        Ok(())
    }

    fn make_dirs(&self, job: i64, directory: &Path) -> Result<(), JobError> {
        match fs::symlink_metadata(directory) {
            Ok(metadata) if metadata.is_dir() => Ok(()),
            Ok(_) => Err(JobError::Conflict),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                self.make_dirs(job, parent(directory)?)?;
                self.record(job, "mkdir", directory, directory, "")?;
                Ok(fs::create_dir(directory)?)
            }
            Err(error) => Err(error.into()),
        }
    }

    fn record(
        &self,
        job: i64,
        kind: &str,
        source: &Path,
        destination: &Path,
        digest: &str,
    ) -> Result<(), JobError> {
        self.db.execute(
            "INSERT INTO undo_log(job_id, kind, source, destination, digest) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![job, kind, text(source)?, text(destination)?, digest],
        )?;
        Ok(())
    }

    pub fn latest(&self) -> Result<Option<i64>, JobError> {
        Ok(self.db.query_row(
            "SELECT MAX(job_id) FROM undo_log WHERE undone=0 AND kind != 'mkdir'",
            [],
            |row| row.get(0),
        )?)
    }

    /// Puts originals back and sets created files aside. Nothing is ever deleted.
    pub fn undo(&self, job: i64) -> Result<usize, JobError> {
        let entries = self
            .db
            .prepare(
                "SELECT id, kind, source, destination, digest FROM undo_log
                 WHERE job_id=?1 AND undone=0 ORDER BY id DESC",
            )?
            .query_map([job], |row| {
                Ok(Entry {
                    id: row.get(0)?,
                    kind: row.get(1)?,
                    source: row.get::<_, String>(2)?.into(),
                    destination: row.get::<_, String>(3)?.into(),
                    digest: row.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let moved = |entry: &Entry| matches!(entry.kind.as_str(), "move" | "set_aside");
        for entry in entries.iter().filter(|entry| moved(entry)) {
            let ready = if entry.destination.exists() {
                !entry.source.exists() && digest(&entry.destination)? == entry.digest
            } else {
                entry.source.exists() && digest(&entry.source)? == entry.digest
            };
            if !ready {
                return Err(JobError::Conflict);
            }
        }
        let mut restored = 0;
        for entry in &entries {
            if moved(entry) && entry.destination.exists() {
                renamest::rename_exclusive(&entry.destination, &entry.source)?;
                restored += 1;
            } else if entry.kind == "create"
                && digest(&entry.destination).is_ok_and(|hash| hash == entry.digest)
            {
                self.aside_created(job, &entry.destination)?;
                restored += 1;
            } else if entry.kind == "mkdir" {
                // Only succeeds while empty, so set-aside files stay.
                let _ = fs::remove_dir(&entry.destination);
            }
            self.db
                .execute("UPDATE undo_log SET undone=1 WHERE id=?1", [entry.id])?;
        }
        Ok(restored)
    }
}

fn parent(path: &Path) -> Result<&Path, JobError> {
    path.parent().ok_or(JobError::Conflict)
}

fn text(path: &Path) -> Result<&str, JobError> {
    path.to_str().ok_or(JobError::Conflict)
}

fn trash_path(job: i64, file: &Path) -> Result<PathBuf, JobError> {
    let name = file.file_name().ok_or(JobError::Conflict)?;
    Ok(parent(file)?
        .join(TRASH_DIR)
        .join(job.to_string())
        .join(name))
}

fn digest(path: &Path) -> Result<String, JobError> {
    if !fs::symlink_metadata(path)?.is_file() {
        return Err(JobError::Conflict);
    }
    let mut hasher = blake3::Hasher::new();
    io::copy(&mut File::open(path)?, &mut hasher)?;
    Ok(hasher.finalize().to_hex().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn undo_leaves_a_replaced_result_where_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let log = UndoLog::open(&dir.path().join("undo.sqlite")).unwrap();
        let to = dir.path().join("result.md");
        let step = Step::Create {
            to: to.clone(),
            contents: "made".into(),
        };
        let job = log.run(dir.path(), &[step]).unwrap();
        fs::write(&to, "mine").unwrap();
        assert_eq!(log.latest().unwrap(), Some(job));
        assert_eq!(log.undo(job).unwrap(), 0);
        assert_eq!(log.latest().unwrap(), None);
        assert_eq!(fs::read_to_string(to).unwrap(), "mine");
    }

    fn snapshot(root: &Path) -> Vec<(PathBuf, Vec<u8>)> {
        let mut files: Vec<_> = fs::read_dir(root)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .filter(|path| path.is_file())
            .map(|path| (path.clone(), fs::read(path).unwrap()))
            .collect();
        files.sort();
        files
    }

    #[test]
    fn run_then_undo_restores_byte_identical_originals_without_deleting() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("drop");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("a.txt"), [0u8, 1, 2, 255]).unwrap();
        fs::write(root.join("b.txt"), "copy").unwrap();
        let before = snapshot(&root);
        let log = UndoLog::open(&dir.path().join("undo.sqlite")).unwrap();
        let job = log
            .run(
                &root,
                &[
                    Step::Move {
                        from: root.join("a.txt"),
                        to: root.join("Documents/a.txt"),
                    },
                    Step::SetAside {
                        from: root.join("b.txt"),
                    },
                    Step::Create {
                        to: root.join("list.csv"),
                        contents: "name\n".into(),
                    },
                    Step::CreateBytes {
                        to: root.join("ready/nested/asset.bin"),
                        contents: vec![0, 255],
                    },
                    Step::Create {
                        to: root.join("deliverables/notes.txt"),
                        contents: "notes".into(),
                    },
                ],
            )
            .unwrap();
        let aside = root.join(TRASH_DIR).join(job.to_string());
        assert!(aside.join("b.txt").exists());
        drop(log);
        let log = UndoLog::open(&dir.path().join("undo.sqlite")).unwrap();
        assert_eq!(log.undo(job).unwrap(), 5);
        assert_eq!(log.undo(job).unwrap(), 0);
        assert_eq!(snapshot(&root), before);
        assert!(!root.join("Documents").exists());
        assert!(!root.join("ready").exists());
        assert!(!root.join("deliverables").exists());
        assert_eq!(
            fs::read(aside.join("ready/nested/asset.bin")).unwrap(),
            [0, 255]
        );
        assert_eq!(
            fs::read_to_string(aside.join("list.csv")).unwrap(),
            "name\n"
        );
    }

    #[test]
    fn a_failed_step_rolls_back_and_undo_never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join("a.txt"), "a").unwrap();
        fs::write(root.join("taken.txt"), "keep").unwrap();
        let log = UndoLog::open(&root.join("undo.sqlite")).unwrap();
        let step = |to: &str| Step::Move {
            from: root.join("a.txt"),
            to: root.join(to),
        };
        let create = Step::Create {
            to: root.join("taken.txt"),
            contents: "new".into(),
        };
        assert!(log.run(root, &[step("Sorted/a.txt"), create]).is_err());
        assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(), "a");
        assert_eq!(fs::read_to_string(root.join("taken.txt")).unwrap(), "keep");
        let job = log.run(root, &[step("b.txt")]).unwrap();
        fs::write(root.join("a.txt"), "new work").unwrap();
        assert!(matches!(log.undo(job), Err(JobError::Conflict)));
        assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(), "new work");
        assert_eq!(fs::read_to_string(root.join("b.txt")).unwrap(), "a");
    }
}
