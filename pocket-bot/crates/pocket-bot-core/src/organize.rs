use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File},
    io::{self, Read},
    path::{Component, Path, PathBuf},
};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use thiserror::Error;

use crate::{
    ingest::{IngestError, IngestOutcome, ingest_file, scan_files},
    platform::TrashAdapter,
};

const PREFIX_LENGTH: u64 = 4096;

#[derive(Debug, Error)]
pub enum OrganizeError {
    #[error("File operation failed: {0}")]
    Io(#[from] io::Error),
    #[error("Scan failed: {0}")]
    Scan(#[from] IngestError),
    #[error("Journal operation failed: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("Path is outside the approved folder or is not a regular file")]
    UnsafePath,
    #[error("Path cannot be written to the local move journal")]
    InvalidPath,
    #[error("File changed or destination already exists; refresh the preview")]
    Changed,
    #[error("A move could not be reconciled; no files were overwritten")]
    RecoveryConflict,
    #[error("SQLite did not enable WAL journaling")]
    WalUnavailable,
}

#[derive(Debug, Serialize)]
pub struct PlannedMove {
    pub from: PathBuf,
    pub to: PathBuf,
    #[serde(skip)]
    hash: String,
}

#[derive(Debug, Serialize)]
pub struct OrganizePlan {
    root: PathBuf,
    pub moves: Vec<PlannedMove>,
    pub duplicate_groups: Vec<Vec<PathBuf>>,
    pub conflicts: Vec<PathBuf>,
}

fn absent(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(false),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(true),
        Err(err) => Err(err),
    }
}

fn hash(path: &Path, limit: u64) -> io::Result<String> {
    let mut file = File::open(path)?.take(limit);
    let mut hasher = blake3::Hasher::new();
    io::copy(&mut file, &mut hasher)?;
    Ok(hasher.finalize().to_hex().to_string())
}

pub fn find_duplicates(files: &[PathBuf]) -> io::Result<Vec<Vec<PathBuf>>> {
    let mut sizes = BTreeMap::<u64, Vec<&PathBuf>>::new();
    for path in files.iter().collect::<BTreeSet<_>>() {
        let meta = fs::symlink_metadata(path)?;
        if meta.is_file() {
            sizes.entry(meta.len()).or_default().push(path);
        }
    }
    let mut duplicates = vec![];
    for group in sizes.into_values().filter(|g| g.len() > 1) {
        let mut prefixes = BTreeMap::<String, Vec<&PathBuf>>::new();
        for path in group {
            prefixes
                .entry(hash(path, PREFIX_LENGTH)?)
                .or_default()
                .push(path);
        }
        for matching in prefixes.into_values().filter(|g| g.len() > 1) {
            let mut full = BTreeMap::<String, Vec<PathBuf>>::new();
            for path in matching {
                full.entry(hash(path, u64::MAX)?)
                    .or_default()
                    .push(path.clone());
            }
            duplicates.extend(full.into_values().filter(|g| g.len() > 1));
        }
    }
    duplicates.sort();
    Ok(duplicates)
}

pub fn category(path: &Path) -> &'static str {
    let extension = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match extension.as_str() {
        "pdf" | "docx" | "txt" | "md" | "markdown" | "json" | "csv" => "Documents",
        "png" | "jpg" | "jpeg" | "svg" | "webp" | "gif" => "Assets",
        "wav" | "aiff" | "aif" | "mp3" | "flac" | "ogg" | "opus" | "m4a" => "Audio",
        _ => "Review",
    }
}

pub fn preview(root: &Path) -> Result<OrganizePlan, OrganizeError> {
    let root = root.canonicalize()?;
    if !root.is_dir() {
        return Err(OrganizeError::UnsafePath);
    }
    let mut files = scan_files(&root)?;
    files.retain(|file| !matches!(ingest_file(file), IngestOutcome::Quarantined { .. }));
    let duplicate_groups = find_duplicates(&files)?;
    let mut moves = vec![];
    let mut conflicts = vec![];
    let mut reserved = BTreeSet::new();
    for from in files {
        let dir = root.join(category(&from));
        if from.starts_with(&dir) {
            continue;
        }
        let to = dir.join(from.file_name().ok_or(OrganizeError::UnsafePath)?);
        if !absent(&to)? || !reserved.insert(to.to_string_lossy().to_lowercase()) {
            conflicts.push(from);
            continue;
        }
        let fingerprint = hash(&from, u64::MAX)?;
        moves.push(PlannedMove {
            from,
            to,
            hash: fingerprint,
        });
    }
    Ok(OrganizePlan {
        root,
        moves,
        duplicate_groups,
        conflicts,
    })
}

fn path_text(path: &Path) -> Result<&str, OrganizeError> {
    path.to_str().ok_or(OrganizeError::InvalidPath)
}

fn validate_source(root: &Path, path: &Path) -> Result<(), OrganizeError> {
    if !path.starts_with(root)
        || !fs::symlink_metadata(path)?.is_file()
        || path.canonicalize()? != path
    {
        return Err(OrganizeError::UnsafePath);
    }
    Ok(())
}

fn validate_destination(root: &Path, path: &Path, mkdir: bool) -> Result<(), OrganizeError> {
    let relative = path
        .strip_prefix(root)
        .map_err(|_| OrganizeError::UnsafePath)?;
    if relative.as_os_str().is_empty()
        || !relative
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
    {
        return Err(OrganizeError::UnsafePath);
    }
    let parent = path.parent().ok_or(OrganizeError::UnsafePath)?;
    if absent(parent)? && mkdir && parent.parent() == Some(root) {
        match fs::create_dir(parent) {
            Ok(()) => (),
            Err(err) if err.kind() == io::ErrorKind::AlreadyExists => (),
            Err(err) => return Err(err.into()),
        }
    }
    if !fs::symlink_metadata(parent)?.is_dir() || parent.canonicalize()? != parent {
        return Err(OrganizeError::UnsafePath);
    }
    if !absent(path)? {
        return Err(OrganizeError::Changed);
    }
    Ok(())
}

pub fn move_to_trash(
    root: &Path,
    path: &Path,
    trash: &dyn TrashAdapter,
) -> Result<(), OrganizeError> {
    let root = root.canonicalize()?;
    let path = if path.is_absolute() {
        path.to_path_buf()
    } else {
        root.join(path)
    };
    if !fs::symlink_metadata(&path)?.is_file() {
        return Err(OrganizeError::UnsafePath);
    }
    let path = path.canonicalize()?;
    validate_source(&root, &path)?;
    if matches!(ingest_file(&path), IngestOutcome::Quarantined { .. }) {
        return Err(OrganizeError::UnsafePath);
    }
    trash.move_to_trash(&path)?;
    Ok(())
}

#[derive(Debug)]
struct JournalMove {
    id: i64,
    from: PathBuf,
    to: PathBuf,
    hash: String,
    state: String,
}

pub struct MoveJournal {
    db: Connection,
    root: PathBuf,
    _lock: File,
}

impl MoveJournal {
    pub fn open(path: &Path, root: &Path) -> Result<Self, OrganizeError> {
        let root = root.canonicalize()?;
        if !root.is_dir() {
            return Err(OrganizeError::UnsafePath);
        }
        let journal_dir = path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or(Path::new("."))
            .canonicalize()?;
        let path = journal_dir.join(path.file_name().ok_or(OrganizeError::UnsafePath)?);
        // Keep the journal outside the user-selected tree, including the WAL sidecar.
        if journal_dir.starts_with(&root)
            || (!absent(&path)? && !fs::symlink_metadata(&path)?.is_file())
        {
            return Err(OrganizeError::UnsafePath);
        }
        let mut lock_path = path.as_os_str().to_os_string();
        lock_path.push(".lock");
        let lock_path = PathBuf::from(lock_path);
        if !absent(&lock_path)? && !fs::symlink_metadata(&lock_path)?.is_file() {
            return Err(OrganizeError::UnsafePath);
        }
        let lock = File::options()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(lock_path)?;
        lock.try_lock().map_err(io::Error::from)?;
        let db = Connection::open(path)?;
        let mode: String = db.query_row("PRAGMA journal_mode=WAL", [], |row| row.get(0))?;
        if !mode.eq_ignore_ascii_case("wal") {
            return Err(OrganizeError::WalUnavailable);
        }
        db.execute_batch(
            "PRAGMA synchronous=FULL;
             CREATE TABLE IF NOT EXISTS move_batches(id INTEGER PRIMARY KEY, root TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS move_journal(
               id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES move_batches(id),
               source TEXT NOT NULL, destination TEXT NOT NULL, digest TEXT NOT NULL,
               state TEXT NOT NULL CHECK(state IN ('planned','moving','moved','undoing','undone','skipped'))
             );"
        )?;
        Ok(Self {
            db,
            root,
            _lock: lock,
        })
    }

    pub fn apply(&mut self, plan: &OrganizePlan) -> Result<usize, OrganizeError> {
        if plan.root != self.root {
            return Err(OrganizeError::UnsafePath);
        }
        self.reconcile()?;
        if plan.moves.is_empty() {
            return Ok(0);
        }
        for action in &plan.moves {
            validate_source(&self.root, &action.from)?;
            if action.to.parent() != Some(self.root.join(category(&action.from)).as_path())
                || !absent(&action.to)?
            {
                return Err(OrganizeError::Changed);
            }
        }

        let txn = self.db.transaction()?;
        txn.execute(
            "INSERT INTO move_batches(root) VALUES (?1)",
            [path_text(&self.root)?],
        )?;
        let batch = txn.last_insert_rowid();
        for action in &plan.moves {
            txn.execute(
                "INSERT INTO move_journal(batch_id, source, destination, digest, state) VALUES (?1, ?2, ?3, ?4, 'planned')",
                params![batch, path_text(&action.from)?, path_text(&action.to)?, action.hash],
            )?;
        }
        txn.commit()?;

        let actions = self.batch_actions(batch, "planned", false)?;
        for action in &actions {
            let result = (|| {
                self.check_move(&action.from, &action.to, &action.hash, true)?;
                self.set_state(action.id, "moving")?;
                renamest::rename_exclusive(&action.from, &action.to)?;
                self.set_state(action.id, "moved")?;
                Ok(())
            })();
            if let Err(err) = result {
                self.reconcile()?;
                return Err(err);
            }
        }
        Ok(actions.len())
    }

    pub fn undo_last_batch(&self) -> Result<usize, OrganizeError> {
        self.reconcile()?;
        let batch = self
            .db
            .query_row(
                "SELECT b.id FROM move_batches b JOIN move_journal m ON m.batch_id=b.id
             WHERE b.root=?1 AND m.state='moved' ORDER BY b.id DESC LIMIT 1",
                [path_text(&self.root)?],
                |row| row.get(0),
            )
            .optional()?;
        let Some(batch) = batch else {
            return Ok(0);
        };
        let actions = self.batch_actions(batch, "moved", true)?;
        for action in &actions {
            self.check_move(&action.to, &action.from, &action.hash, false)?;
        }
        for action in &actions {
            self.check_move(&action.to, &action.from, &action.hash, false)?;
            self.set_state(action.id, "undoing")?;
            renamest::rename_exclusive(&action.to, &action.from)?;
            self.set_state(action.id, "undone")?;
        }
        Ok(actions.len())
    }

    fn check_move(
        &self,
        from: &Path,
        to: &Path,
        digest: &str,
        mkdir: bool,
    ) -> Result<(), OrganizeError> {
        validate_source(&self.root, from)?;
        if hash(from, u64::MAX)? != digest {
            return Err(OrganizeError::Changed);
        }
        validate_destination(&self.root, to, mkdir)
    }

    fn batch_actions(
        &self,
        batch: i64,
        state: &str,
        reverse: bool,
    ) -> Result<Vec<JournalMove>, OrganizeError> {
        let ordering = if reverse { "DESC" } else { "ASC" };
        let values = self.db.prepare(&format!(
            "SELECT id, source, destination, digest, state FROM move_journal WHERE batch_id=?1 AND state=?2 ORDER BY id {ordering}"
        ))?.query_map(params![batch, state], read_move)?.collect::<rusqlite::Result<_>>()?;
        Ok(values)
    }

    fn set_state(&self, id: i64, state: &str) -> rusqlite::Result<()> {
        self.db.execute(
            "UPDATE move_journal SET state=?1 WHERE id=?2",
            params![state, id],
        )?;
        Ok(())
    }

    fn reconcile(&self) -> Result<(), OrganizeError> {
        let actions = self.db.prepare(
            "SELECT m.id, m.source, m.destination, m.digest, m.state FROM move_journal m
             JOIN move_batches b ON b.id=m.batch_id WHERE b.root=?1 AND m.state IN ('planned','moving','undoing')"
        )?.query_map([path_text(&self.root)?], read_move)?.collect::<rusqlite::Result<Vec<_>>>()?;
        for action in actions {
            if action.state == "planned" {
                self.set_state(action.id, "skipped")?;
                continue;
            }
            let (from, to, before, after) = if action.state == "moving" {
                (&action.from, &action.to, "skipped", "moved")
            } else {
                (&action.to, &action.from, "moved", "undone")
            };
            let state = if !absent(from)? {
                validate_source(&self.root, from)?;
                if hash(from, u64::MAX)? != action.hash {
                    return Err(OrganizeError::RecoveryConflict);
                }
                before
            } else if !absent(to)? {
                validate_source(&self.root, to)?;
                if hash(to, u64::MAX)? != action.hash {
                    return Err(OrganizeError::RecoveryConflict);
                }
                after
            } else {
                return Err(OrganizeError::RecoveryConflict);
            };
            self.set_state(action.id, state)?;
        }
        Ok(())
    }
}

fn read_move(row: &rusqlite::Row<'_>) -> rusqlite::Result<JournalMove> {
    Ok(JournalMove {
        id: row.get(0)?,
        from: PathBuf::from(row.get::<_, String>(1)?),
        to: PathBuf::from(row.get::<_, String>(2)?),
        hash: row.get(3)?,
        state: row.get(4)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::{
        UnavailableTrash,
        testing::{DirectoryTrash, RecordingTrash},
    };

    #[test]
    fn duplicate_search_compares_full_content_after_prefix() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.txt");
        let b = dir.path().join("b.txt");
        let c = dir.path().join("c.txt");
        let mut content = vec![b'a'; PREFIX_LENGTH as usize + 1];
        fs::write(&a, &content).unwrap();
        fs::write(&b, &content).unwrap();
        *content.last_mut().unwrap() = b'b';
        fs::write(&c, &content).unwrap();
        assert_eq!(
            find_duplicates(&[a.clone(), c, b.clone()]).unwrap(),
            [vec![a, b]]
        );
        assert!(find_duplicates(&[]).unwrap().is_empty());
    }

    #[test]
    fn corrupt_files_are_not_offered_for_cleanup_or_sent_to_trash() {
        let dir = tempfile::tempdir().unwrap();
        let first = dir.path().join("first.json");
        let second = dir.path().join("second.json");
        fs::write(&first, "{bad").unwrap();
        fs::write(&second, "{bad").unwrap();
        let plan = preview(dir.path()).unwrap();
        assert!(plan.moves.is_empty());
        assert!(plan.duplicate_groups.is_empty());
        let trash = RecordingTrash::default();
        assert!(move_to_trash(dir.path(), &first, &trash).is_err());
        assert!(trash.paths().unwrap().is_empty());
        assert_eq!(fs::read_to_string(first).unwrap(), "{bad");
    }

    #[test]
    fn preview_does_not_reserve_case_only_destination_variants() {
        let dir = tempfile::tempdir().unwrap();
        for (folder, name) in [("a", "Notes.txt"), ("b", "notes.txt")] {
            let folder = dir.path().join(folder);
            fs::create_dir(&folder).unwrap();
            fs::write(folder.join(name), name).unwrap();
        }
        let plan = preview(dir.path()).unwrap();
        assert_eq!(plan.moves.len(), 1);
        assert_eq!(plan.conflicts.len(), 1);
        assert!(plan.conflicts[0].ends_with("b/notes.txt"));
    }

    #[test]
    fn preview_is_dry_run_and_persistent_wal_supports_undo() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("files");
        fs::create_dir(&root).unwrap();
        let from = root.join("notes.md");
        let to = root.join("Documents/notes.md");
        fs::write(&from, "notes").unwrap();
        let db = dir.path().join("journal.sqlite");
        let plan = preview(&root).unwrap();
        assert!(from.exists());
        assert!(!to.exists());
        let mut journal = MoveJournal::open(&db, &root).unwrap();
        assert!(MoveJournal::open(&db, &root).is_err());
        assert_eq!(
            journal
                .db
                .query_row("PRAGMA journal_mode", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "wal"
        );
        assert_eq!(journal.apply(&plan).unwrap(), 1);
        assert!(!from.exists());
        assert_eq!(fs::read_to_string(&to).unwrap(), "notes");
        drop(journal);
        let journal = MoveJournal::open(&db, &root).unwrap();
        fs::write(&from, "replacement").unwrap();
        assert!(matches!(
            journal.undo_last_batch(),
            Err(OrganizeError::Changed)
        ));
        assert_eq!(fs::read_to_string(&from).unwrap(), "replacement");
        fs::rename(&from, root.join("elsewhere")).unwrap();
        assert_eq!(journal.undo_last_batch().unwrap(), 1);
        assert_eq!(journal.undo_last_batch().unwrap(), 0);
        assert_eq!(fs::read_to_string(&from).unwrap(), "notes");
    }

    #[test]
    fn detects_a_move_interrupted_between_filesystem_and_journal_writes() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("files");
        fs::create_dir(&root).unwrap();
        let source = root.join("notes.md");
        fs::write(&source, "notes").unwrap();
        let plan = preview(&root).unwrap();
        let db = dir.path().join("journal.sqlite");
        let mut journal = MoveJournal::open(&db, &root).unwrap();
        journal.apply(&plan).unwrap();
        journal
            .db
            .execute("UPDATE move_journal SET state='moving'", [])
            .unwrap();
        assert_eq!(journal.undo_last_batch().unwrap(), 1);
        assert!(source.exists());
    }

    #[test]
    fn trash_is_only_delegated_never_unlinked() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("notes.md");
        fs::write(&file, "notes").unwrap();
        let trash = RecordingTrash::default();
        move_to_trash(dir.path(), Path::new("notes.md"), &trash).unwrap();
        assert_eq!(trash.paths().unwrap(), [file.canonicalize().unwrap()]);
        assert!(move_to_trash(dir.path(), &file, &UnavailableTrash).is_err());
        assert!(move_to_trash(dir.path(), Path::new("../outside.txt"), &trash).is_err());
        assert!(file.exists());
        let discarded = tempfile::tempdir().unwrap();
        move_to_trash(dir.path(), &file, &DirectoryTrash(discarded.path().into())).unwrap();
        assert!(!file.exists());
        assert_eq!(
            fs::read_to_string(discarded.path().join("notes.md")).unwrap(),
            "notes"
        );
    }
}
