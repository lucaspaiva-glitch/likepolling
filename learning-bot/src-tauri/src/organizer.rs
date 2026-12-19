use crate::library::Library;
use anyhow::{ensure, Context, Result};
use rusqlite::params;
use serde::Serialize;
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};

#[derive(Clone, Debug, Serialize)]
pub struct DiskPlanItem {
    pub source_id: i64,
    pub title: String,
    pub folder: String,
    pub dest_name: String,
    pub dest_path: String,
    pub size_bytes: usize,
    pub collision_renamed: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct DiskPlanFolder {
    pub folder: String,
    pub count: usize,
    pub files: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct DiskPlan {
    pub target_root: String,
    pub total_files: usize,
    pub total_size_bytes: usize,
    pub original_folder_count: usize,
    pub folders: Vec<DiskPlanFolder>,
    pub items: Vec<DiskPlanItem>,
}

#[derive(Clone, Debug, Serialize)]
pub struct DiskExportResult {
    pub export_id: i64,
    pub target_root: String,
    pub written_count: usize,
    pub verified_count: usize,
    pub folders_created: usize,
    pub paths: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct UndoResult {
    pub export_id: i64,
    pub target_root: String,
    pub removed_files: usize,
    pub removed_dirs: usize,
}

pub fn sanitize_segment(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    let safe = if trimmed.is_empty() {
        "item".to_owned()
    } else {
        trimmed.chars().take(120).collect()
    };
    let upper = safe.to_ascii_uppercase();
    let stem = upper.split('.').next().unwrap_or("");
    if matches!(
        stem,
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    ) {
        format!("_{safe}")
    } else {
        safe
    }
}

fn validate_target_root(target_dir: &Path) -> Result<PathBuf> {
    ensure!(
        target_dir.is_absolute(),
        "Choose a full folder path on your computer."
    );
    let lower = target_dir.to_string_lossy().to_ascii_lowercase();
    ensure!(
        !matches!(
            lower.trim_end_matches(['\\', '/']),
            "c:" | "c:\\windows" | "c:\\program files" | "c:\\program files (x86)" | "/"
        ),
        "Choose a personal folder such as Desktop or Documents instead of a system folder."
    );
    Ok(target_dir.to_path_buf())
}

fn path_key(path: &Path) -> String {
    path.to_string_lossy().to_ascii_lowercase()
}

fn resolve_collision(path: &Path, reserved: &HashSet<String>) -> (PathBuf, bool) {
    if !path.exists() && !reserved.contains(&path_key(path)) {
        return (path.to_path_buf(), false);
    }
    let parent = path.parent().unwrap_or_else(|| Path::new(""));
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = path.extension().and_then(|s| s.to_str());
    for n in 2..=9999 {
        let candidate_name = match ext {
            Some(ext) if !ext.is_empty() => format!("{stem} ({n}).{ext}"),
            _ => format!("{stem} ({n})"),
        };
        let candidate = parent.join(candidate_name);
        if !candidate.exists() && !reserved.contains(&path_key(&candidate)) {
            return (candidate, true);
        }
    }
    (path.to_path_buf(), true)
}

pub fn preview_plan(
    library: &Library,
    target_dir: &Path,
    instruction: Option<&str>,
) -> Result<DiskPlan> {
    let target_root = validate_target_root(target_dir)?;
    let sources = library.list_sources()?;
    ensure!(!sources.is_empty(), "Drop files first before organizing on disk.");

    let folder_map: HashMap<i64, String> = if instruction.is_some_and(|s| !s.trim().is_empty()) {
        library
            .compute_organization(instruction)?
            .into_iter()
            .map(|(id, _, folder)| (id, folder))
            .collect()
    } else {
        library.current_folders_for_export()?
    };

    let mut reserved = HashSet::new();
    let mut items = Vec::with_capacity(sources.len());
    let mut by_folder: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut original_folders = HashSet::new();

    for source in &sources {
        let (original_path, stored_len) = library.source_disk_info(source.id)?;
        let original = original_path.as_deref().map(Path::new);
        if let Some(parent) = original.and_then(Path::parent) {
            original_folders.insert(parent.to_path_buf());
        }
        let disk_len = original.and_then(|path| fs::metadata(path).ok())
            .filter(|meta| meta.is_file()).and_then(|meta| usize::try_from(meta.len()).ok());
        // The organizer exports the indexed snapshot, not a file edited since intake.
        let size_bytes = disk_len.filter(|len| *len == stored_len).unwrap_or(stored_len);
        let raw_folder = folder_map
            .get(&source.id)
            .map(String::as_str)
            .unwrap_or("General");
        let segments: Vec<String> = raw_folder
            .replace('\\', "/")
            .split('/')
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "." && *s != "..")
            .map(sanitize_segment)
            .collect();
        let display_folder = if segments.is_empty() {
            "General".to_owned()
        } else {
            segments.join("/")
        };
        let mut dir = target_root.clone();
        for seg in display_folder.split('/') {
            dir.push(seg);
        }
        let file_name = sanitize_segment(&source.title);
        let raw_dest = dir.join(file_name);
        let (dest, collision_renamed) = resolve_collision(&raw_dest, &reserved);
        reserved.insert(path_key(&dest));
        let final_name = dest
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&source.title)
            .to_owned();
        by_folder
            .entry(display_folder.clone())
            .or_default()
            .push(final_name.clone());
        items.push(DiskPlanItem {
            source_id: source.id,
            title: source.title.clone(),
            folder: display_folder,
            dest_name: final_name,
            dest_path: dest.to_string_lossy().into_owned(),
            size_bytes,
            collision_renamed,
        });
    }

    let folders = by_folder
        .into_iter()
        .map(|(folder, files)| DiskPlanFolder {
            count: files.len(),
            folder,
            files,
        })
        .collect();

    Ok(DiskPlan {
        target_root: target_root.to_string_lossy().into_owned(),
        total_files: items.len(),
        total_size_bytes: items.iter().map(|item| item.size_bytes).sum(),
        original_folder_count: original_folders.len(),
        folders,
        items,
    })
}

fn ensure_dir_tracked(dir: &Path, created_dirs: &mut Vec<PathBuf>) -> Result<()> {
    if dir.exists() {
        return Ok(());
    }
    let mut missing = Vec::new();
    let mut cursor = dir;
    while !cursor.exists() {
        missing.push(cursor.to_path_buf());
        match cursor.parent() {
            Some(parent) => cursor = parent,
            None => break,
        }
    }
    fs::create_dir_all(dir)
        .with_context(|| format!("Couldn't create folder {}", dir.display()))?;
    for path in missing.into_iter().rev() {
        if !created_dirs.contains(&path) {
            created_dirs.push(path);
        }
    }
    Ok(())
}

pub fn write_verified(path: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write;

    let mut output = fs::OpenOptions::new().write(true).create_new(true).open(path)
        .with_context(|| format!("Couldn't create {}", path.display()))?;
    let written = output.write_all(bytes);
    drop(output);
    let verified = written
        .context("Couldn't finish writing the file.")
        .and_then(|()| {
            ensure!(fs::read(path)? == bytes, "The saved file did not match the original.");
            Ok(())
        });
    if verified.is_err() {
        let _ = fs::remove_file(path);
    }
    verified.with_context(|| format!("Couldn't verify {} on disk", path.display()))
}

pub fn apply_plan(
    library: &mut Library,
    target_dir: &Path,
    instruction: Option<&str>,
) -> Result<DiskExportResult> {
    let plan = preview_plan(library, target_dir, instruction)?;
    if instruction.is_some_and(|s| !s.trim().is_empty()) {
        library.organize(instruction)?;
    }
    let mut created_dirs: Vec<PathBuf> = Vec::new();
    let mut written_paths: Vec<String> = Vec::new();

    let exported = (|| -> Result<i64> {
        for item in &plan.items {
            let dest = PathBuf::from(&item.dest_path);
            if let Some(parent) = dest.parent() {
                ensure_dir_tracked(parent, &mut created_dirs)?;
            }
            let bytes = library.source_bytes(item.source_id)?;
            write_verified(&dest, &bytes)?;
            written_paths.push(item.dest_path.clone());
        }

        let dirs_strings: Vec<String> = created_dirs
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        library.0.execute(
            "INSERT INTO disk_exports (target_root, files_json, dirs_json, undone) VALUES (?1, ?2, ?3, 0)",
            params![
                plan.target_root,
                serde_json::to_string(&written_paths)?,
                serde_json::to_string(&dirs_strings)?,
            ],
        )?;
        Ok(library.0.last_insert_rowid())
    })();
    if exported.is_err() {
        for path in &written_paths {
            let _ = fs::remove_file(path);
        }
        for path in created_dirs.iter().rev() {
            let _ = fs::remove_dir(path);
        }
    }
    let export_id = exported?;

    Ok(DiskExportResult {
        export_id,
        target_root: plan.target_root,
        written_count: written_paths.len(),
        verified_count: written_paths.len(),
        folders_created: created_dirs.len(),
        paths: written_paths,
    })
}

pub fn undo_export(library: &mut Library, export_id: Option<i64>) -> Result<UndoResult> {
    let row: (i64, String, String, String) = if let Some(id) = export_id {
        library
            .0
            .query_row(
                "SELECT id, target_root, files_json, dirs_json FROM disk_exports WHERE id=?1 AND undone=0",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .context("That disk export was already undone or doesn't exist.")?
    } else {
        library
            .0
            .query_row(
                "SELECT id, target_root, files_json, dirs_json FROM disk_exports WHERE undone=0 ORDER BY id DESC LIMIT 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .context("There is no recent folder export to undo.")?
    };

    let (id, target_root, files_json, dirs_json) = row;
    let root_path = PathBuf::from(&target_root);
    let files: Vec<String> = serde_json::from_str(&files_json).unwrap_or_default();
    let mut dirs: Vec<String> = serde_json::from_str(&dirs_json).unwrap_or_default();

    let mut removed_files = 0usize;
    for f in &files {
        let path = PathBuf::from(f);
        if path.starts_with(&root_path) && path.is_file() && fs::remove_file(&path).is_ok() {
            removed_files += 1;
        }
    }

    // Remove deepest newly-created directories first (only succeeds if empty)
    dirs.sort_by_key(|d| std::cmp::Reverse(d.len()));
    let mut removed_dirs = 0usize;
    for d in &dirs {
        let path = PathBuf::from(d);
        if path.starts_with(&root_path) && path.is_dir() && fs::remove_dir(&path).is_ok() {
            removed_dirs += 1;
        }
    }

    library
        .0
        .execute("UPDATE disk_exports SET undone=1 WHERE id=?1", [id])?;

    Ok(UndoResult {
        export_id: id,
        target_root,
        removed_files,
        removed_dirs,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::brain::Brain;

    #[test]
    fn preview_apply_and_undo_organized_folders_safely() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("Pocket Bot Organized");
        let mut library = Library::open(Path::new(":memory:")).unwrap();
        let brain = Brain {
            root: "unavailable".into(),
            runtimes: "unavailable".into(),
        };
        let c1 = crate::source::parse("txt", b"Quarterly report notes").unwrap();
        library
            .add(&brain, "notes.txt", None, b"Quarterly report notes", &c1)
            .unwrap();
        let c2 = crate::source::parse_image(
            "png",
            "hero.png",
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x03\x20\x00\x00\x02\x58",
        )
        .unwrap();
        library
            .add(
                &brain,
                "hero.png",
                None,
                b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x03\x20\x00\x00\x02\x58",
                &c2,
            )
            .unwrap();

        let plan = preview_plan(&library, &target, None).unwrap();
        assert_eq!(plan.total_files, 2);
        assert_eq!(plan.total_size_bytes, 24 + "Quarterly report notes".len());
        assert!(!target.exists());

        let result = apply_plan(&mut library, &target, None).unwrap();
        assert_eq!(result.written_count, 2);
        assert_eq!(result.verified_count, 2);
        for p in &result.paths {
            assert!(Path::new(p).is_file(), "expected file at {p}");
        }

        let undo = undo_export(&mut library, Some(result.export_id)).unwrap();
        assert_eq!(undo.removed_files, 2);
        assert!(!target.exists());
    }

    #[test]
    fn legacy_zero_size_uses_disk_or_snapshot_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let original = dir.path().join("report.txt");
        let contents = b"legacy document content";
        fs::write(&original, contents).unwrap();
        let mut lib = Library::open(Path::new(":memory:")).unwrap();
        let brain = crate::brain::Brain { root: "unavailable".into(), runtimes: "unavailable".into() };
        let chunks = crate::source::parse("txt", contents).unwrap();
        lib.add(&brain, "report.txt", None, contents, &chunks).unwrap();
        lib.0.execute("UPDATE sources SET size_bytes=0, original_path=?1", [original.to_str().unwrap()]).unwrap();
        let out = dir.path().join("output");
        assert_eq!(preview_plan(&lib, &out, None).unwrap().total_size_bytes, contents.len());
        fs::remove_file(original).unwrap();
        assert_eq!(preview_plan(&lib, &out, None).unwrap().total_size_bytes, contents.len());
    }

    #[test]
    fn case_variant_filenames_do_not_overwrite_each_other() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("CaseSafe");
        let mut library = Library::open(Path::new(":memory:")).unwrap();
        let brain = Brain {
            root: "unavailable".into(),
            runtimes: "unavailable".into(),
        };
        let c1 = crate::source::parse("txt", b"First version").unwrap();
        library
            .add(&brain, "Report.txt", None, b"First version", &c1)
            .unwrap();
        let c2 = crate::source::parse("txt", b"Second version").unwrap();
        library
            .add(&brain, "report.txt", None, b"Second version", &c2)
            .unwrap();

        let result = apply_plan(&mut library, &target, None).unwrap();
        assert_eq!(result.written_count, 2);
        assert_ne!(
            result.paths[0].to_ascii_lowercase(),
            result.paths[1].to_ascii_lowercase()
        );
        let contents: Vec<String> = result
            .paths
            .iter()
            .map(|p| fs::read_to_string(p).unwrap())
            .collect();
        assert!(contents.contains(&"First version".to_owned()));
        assert!(contents.contains(&"Second version".to_owned()));
    }

    #[test]
    fn preview_names_the_exact_collision_safe_destination() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("Audio").join("WAV & Stems");
        fs::create_dir_all(&target).unwrap();
        fs::write(target.join("studio-loop.wav"), b"existing").unwrap();
        let mut library = Library::open(Path::new(":memory:")).unwrap();
        let brain = Brain { root: "unavailable".into(), runtimes: "unavailable".into() };
        let chunks = crate::source::parse("txt", b"Audio fixture").unwrap();
        library.add(&brain, "studio-loop.wav", None, b"audio", &chunks).unwrap();
        let plan = preview_plan(&library, dir.path(), None).unwrap();
        let item = &plan.items[0];
        assert_eq!(item.folder, "Audio/WAV & Stems");
        assert_eq!(item.dest_name, "studio-loop (2).wav");
        assert_eq!(item.dest_path, target.join(&item.dest_name).to_string_lossy());
        assert!(item.collision_renamed);
        assert_eq!(plan.total_size_bytes, 5);
    }

    #[test]
    fn matched_session_and_companion_audio_share_a_project_folder() {
        let dir = tempfile::tempdir().unwrap();
        let mut library = Library::open(Path::new(":memory:")).unwrap();
        let brain = Brain { root: "unavailable".into(), runtimes: "unavailable".into() };
        for (kind, title, relative) in [
            ("rpp", "Studio.rpp", "Music/Studio.rpp"),
            ("wav", "Drums.wav", "Music/Audio Files/Drums.wav"),
            ("wav", "Unrelated.wav", "Downloads/Unrelated.wav"),
        ] {
            let (category, folder_path, tags) = crate::source::classify(kind, title, "");
            let path = dir.path().join(relative);
            let meta = crate::library::SourceMetadata {
                kind,
                category: &category,
                folder_path: &folder_path,
                tags: &tags,
                summary: "",
                original_path: path.to_str(),
            };
            let chunks = crate::source::parse("txt", title.as_bytes()).unwrap();
            library.add_with_meta(&brain, title, None, title.as_bytes(), &chunks, &meta).unwrap();
        }
        let plan = preview_plan(&library, dir.path(), Some("default")).unwrap();
        for item in plan.items {
            assert_eq!(item.folder, match item.title.as_str() {
                "Unrelated.wav" => "Audio/WAV & Stems",
                "Drums.wav" => "Audio/DAW Sessions/Studio/Audio Files",
                _ => "Audio/DAW Sessions/Studio",
            });
        }
    }
}
