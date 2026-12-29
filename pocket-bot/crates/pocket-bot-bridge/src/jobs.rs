use std::{
    fs,
    path::{Path, PathBuf},
};

use pocket_bot_core::{
    assets_prep, audio_pack,
    brand_book::BrandFact,
    brand_fix, deliverables,
    ingest::{Extracted, IngestOutcome, ingest_file},
    jobs::{Step, UndoLog},
    money_cleaner,
    organize::{category, find_duplicates},
};
use serde::Serialize;

use super::{Bridge, Result, unavailable};

const UNDO_FILE: &str = "undo.sqlite";
const MAX_DROP_FILES: usize = 500;
const MAX_COPY: usize = 200_000;

#[derive(Debug, Serialize)]
pub struct Offer {
    pub action: &'static str,
    pub label: &'static str,
}

#[derive(Debug, Serialize)]
pub struct DropPlan {
    pub files: Vec<PathBuf>,
    /// The first dropped folder, where results are saved.
    pub folder: Option<PathBuf>,
    pub offers: Vec<Offer>,
}

#[derive(Debug, Serialize)]
pub struct JobResult {
    pub job: i64,
    pub title: &'static str,
    pub count: usize,
    pub copy: String,
    pub folder: PathBuf,
}

impl Bridge {
    /// Only call for paths supplied by native drag/drop or the folder watcher.
    pub fn grant_drop(&self, paths: impl IntoIterator<Item = PathBuf>) -> Result<Vec<PathBuf>> {
        let mut approved = vec![];
        for path in paths {
            if path.is_dir() {
                approved.extend(self.grant_folder(&path));
            } else {
                approved.extend(self.grant_files([path])?);
            }
        }
        Ok(approved)
    }

    pub fn drop_plan(&self, paths: &[PathBuf]) -> Result<DropPlan> {
        let files = self.drop_files(paths)?;
        let folder = paths.iter().find(|path| path.is_dir()).cloned();
        let audio_output = folder
            .as_deref()
            .is_none_or(|path| !audio_pack::protected(path));
        let movable: Vec<_> = files
            .iter()
            .filter(|p| !audio_pack::protected(p))
            .cloned()
            .collect();
        let mut offers = vec![];
        for (supported, action, label) in [
            (
                audio_output && files.iter().any(|file| audio_pack::supports(file)),
                "ucs_organize",
                "Organize UCS stems",
            ),
            (
                audio_output && audio_pack::master(&files).is_some(),
                "release_pack",
                "Build release pack",
            ),
            (
                files.iter().any(|file| assets_prep::supports(file)),
                "asset_prep",
                "Prep images",
            ),
            (
                files.iter().any(|file| money_cleaner::supports(file)),
                "money_clean",
                "Clean statements",
            ),
            (
                files.iter().any(|file| brand_fix::supports(file)),
                "brand_fix",
                "Fix brand copy",
            ),
            (!files.is_empty(), "deliverables", "Export pack"),
        ] {
            if supported {
                offers.push(Offer { action, label });
            }
        }
        if offers.len() < 3 && !duplicates(&movable)?.is_empty() {
            offers.push(Offer {
                action: "duplicates",
                label: "Set aside duplicates",
            });
        }
        if offers.len() < 3 && !sort_steps(&movable)?.is_empty() {
            offers.push(Offer {
                action: "sort",
                label: "Sort into folders",
            });
        }
        if offers.len() < 3 && !gathered_text(&files).is_empty() {
            offers.push(Offer {
                action: "text",
                label: "Gather the text",
            });
        }
        if !files.is_empty() {
            offers.push(Offer {
                action: "list",
                label: "Make a file list",
            });
        }
        offers.truncate(3);
        Ok(DropPlan {
            files,
            folder,
            offers,
        })
    }

    /// `columns` are the file list headings in the buyer's language.
    pub fn job_run(
        &self,
        paths: &[PathBuf],
        action: &str,
        columns: &[String],
        into: Option<&Path>,
    ) -> Result<JobResult> {
        self.job_run_localized(paths, action, columns, into, "en")
    }

    pub fn job_run_localized(
        &self,
        paths: &[PathBuf],
        action: &str,
        columns: &[String],
        into: Option<&Path>,
        locale: &str,
    ) -> Result<JobResult> {
        let _running = self.jobs.lock().map_err(unavailable)?;
        let files = self.drop_files(paths)?;
        let folder = match into.or(paths
            .first()
            .map(PathBuf::as_path)
            .filter(|path| path.is_dir()))
        {
            Some(path) => self.require_folder(path)?,
            _ => files
                .first()
                .and_then(|file| file.parent())
                .ok_or("There are no files to work on.")?
                .to_path_buf(),
        };
        if matches!(action, "ucs_organize" | "release_pack") {
            if audio_pack::protected(&folder) {
                return Err("Choose an output folder outside the live project.".into());
            }
            let (title, output) = if action == "ucs_organize" {
                (
                    "UCS files ready: {n}",
                    audio_pack::organize(&files, &folder, locale),
                )
            } else {
                (
                    "Release files ready: {n}",
                    audio_pack::release(&files, &folder, locale),
                )
            };
            let output = output.map_err(|error| error.to_string())?;
            let count = output.steps.len();
            let job = self
                .undo_log()?
                .run(&folder, &output.steps)
                .map_err(|_| "Could not finish. Your originals are unchanged.")?;
            return Ok(JobResult {
                job,
                title,
                count,
                copy: output.copy,
                folder: output.folder,
            });
        }
        if matches!(
            action,
            "deliverables" | "asset_prep" | "money_clean" | "brand_fix"
        ) {
            let facts = self.with_brand(|store| store.brand_memory_list().map_err(unavailable))?;
            let (title, output) = match action {
                "deliverables" => (
                    "Finished files: {n}",
                    deliverables::prepare(&files, &folder, &facts),
                ),
                "asset_prep" => (
                    "Prepared assets: {n}",
                    assets_prep::prepare_localized(&files, &folder, &facts, locale),
                ),
                "money_clean" => (
                    "Statement exports: {n}",
                    money_cleaner::prepare(&files, &folder, &facts),
                ),
                _ => (
                    "Brand-safe files: {n}",
                    brand_fix::prepare(&files, &folder, &facts),
                ),
            };
            let output = output.map_err(|error| error.to_string())?;
            let job = self
                .undo_log()?
                .run(&folder, &output.steps)
                .map_err(|_| "Could not finish. Your originals are unchanged.")?;
            let mut copy = output.copy;
            if copy.is_empty() {
                copy = output
                    .steps
                    .iter()
                    .filter_map(|step| match step {
                        Step::Create { to, .. } | Step::CreateBytes { to, .. } => {
                            Some(file_name(to))
                        }
                        _ => None,
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
            }
            return Ok(JobResult {
                job,
                title,
                count: output.steps.len(),
                copy,
                folder: output.folder,
            });
        }
        let (title, count, copy, steps) = match action {
            "sort" => {
                let files: Vec<_> = files
                    .into_iter()
                    .filter(|p| !audio_pack::protected(p))
                    .collect();
                let steps = sort_steps(&files)?;
                let lines = steps
                    .iter()
                    .filter_map(|step| match step {
                        Step::Move { from, to } => Some(format!(
                            "{} → {}/{}",
                            file_name(from),
                            to.parent().map(file_name).unwrap_or_default(),
                            file_name(to)
                        )),
                        _ => None,
                    })
                    .collect::<Vec<_>>();
                ("Sorted files: {n}", lines.len(), lines.join("\n"), steps)
            }
            "duplicates" => {
                let files: Vec<_> = files
                    .into_iter()
                    .filter(|p| !audio_pack::protected(p))
                    .collect();
                let extras = duplicates(&files)?;
                (
                    "Set aside files: {n}",
                    extras.len(),
                    extras
                        .iter()
                        .map(|path| file_name(path))
                        .collect::<Vec<_>>()
                        .join("\n"),
                    extras
                        .into_iter()
                        .map(|from| Step::SetAside { from })
                        .collect(),
                )
            }
            "text" => {
                let text = gathered_text(&files);
                let to = unused(&folder, "Pocket Bot copy", "md")?;
                let step = Step::Create {
                    to,
                    contents: text.clone(),
                };
                ("Your text is ready", 1, text, vec![step])
            }
            "list" => {
                let mut csv = match columns {
                    [file, folder, bytes] => {
                        format!("{},{},{}\n", cell(file), cell(folder), cell(bytes))
                    }
                    _ => "File,Folder,Bytes\n".into(),
                };
                for file in &files {
                    let size = fs::metadata(file).map_err(unavailable)?.len();
                    csv.push_str(&format!(
                        "{},{},{size}\n",
                        cell(&file_name(file)),
                        cell(&file.parent().map(file_name).unwrap_or_default())
                    ));
                }
                let step = Step::Create {
                    to: unused(&folder, "Pocket Bot file list", "csv")?,
                    contents: csv.clone(),
                };
                ("Listed files: {n}", files.len(), csv, vec![step])
            }
            _ => return Err("That action is unavailable.".into()),
        };
        if steps.is_empty() {
            return Err("Nothing needed changing.".into());
        }
        // Moves happen beside the originals, so that is the folder to open.
        let folder = match steps.first() {
            Some(Step::Move { from, .. } | Step::SetAside { from }) => {
                from.parent().map(Path::to_path_buf).unwrap_or(folder)
            }
            _ => folder,
        };
        let job = self
            .undo_log()?
            .run(&folder, &steps)
            .map_err(|_| "Could not finish. Your originals are unchanged.")?;
        Ok(JobResult {
            job,
            title,
            count,
            copy,
            folder,
        })
    }

    pub fn job_undo(&self, job: i64) -> Result<usize> {
        let _running = self.jobs.lock().map_err(unavailable)?;
        self.undo_log()?
            .undo(job)
            .map_err(|error| error.to_string())
    }

    pub fn job_latest(&self) -> Result<Option<(i64, PathBuf)>> {
        let _running = self.jobs.lock().map_err(unavailable)?;
        let log = self.undo_log()?;
        log.latest()
            .map_err(unavailable)?
            .map(|job| Ok((job, log.output_folder(job).map_err(unavailable)?)))
            .transpose()
    }

    pub fn job_folder(&self, job: i64) -> Result<PathBuf> {
        self.undo_log()?.output_folder(job).map_err(unavailable)
    }

    pub fn brand_memory(&self, facts: &[BrandFact]) -> Result<Vec<BrandFact>> {
        self.with_brand(|store| {
            store.brand_memory_add(facts).map_err(unavailable)?;
            store.brand_memory_list().map_err(unavailable)
        })
    }

    fn undo_log(&self) -> Result<UndoLog> {
        UndoLog::open(&self.data.join(UNDO_FILE)).map_err(unavailable)
    }

    /// Dropped files plus the visible top level of dropped folders.
    fn drop_files(&self, paths: &[PathBuf]) -> Result<Vec<PathBuf>> {
        let mut files = vec![];
        for path in paths {
            if path.is_dir() {
                let root = self.require_folder(path)?;
                let mut children = vec![];
                for entry in fs::read_dir(&root).map_err(unavailable)? {
                    let entry = entry.map_err(unavailable)?;
                    if entry.file_type().map_err(unavailable)?.is_file()
                        && !entry.file_name().to_string_lossy().starts_with('.')
                    {
                        children.push(entry.path());
                    }
                }
                children.sort();
                files.extend(children);
            } else if path.exists() {
                files.push(self.require_file(path)?);
            }
        }
        let mut seen = std::collections::HashSet::new();
        files.retain(|file| seen.insert(file.clone()));
        files.truncate(MAX_DROP_FILES);
        Ok(files)
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn cell(value: &str) -> String {
    let guard = if value.starts_with(['=', '+', '-', '@']) {
        "'"
    } else {
        ""
    };
    format!("\"{guard}{}\"", value.replace('"', "\"\""))
}

fn unused(folder: &Path, stem: &str, extension: &str) -> Result<PathBuf> {
    (1..100)
        .map(|n| {
            folder.join(if n == 1 {
                format!("{stem}.{extension}")
            } else {
                format!("{stem} {n}.{extension}")
            })
        })
        .find(|path| !path.exists())
        .ok_or_else(|| "There are too many results with this name.".into())
}

fn sort_steps(files: &[PathBuf]) -> Result<Vec<Step>> {
    let mut taken = std::collections::HashSet::new();
    let mut steps = vec![];
    for from in files {
        let (Some(parent), Some(name)) = (from.parent(), from.file_name()) else {
            continue;
        };
        let folder = category(from);
        if parent.ends_with(folder) || parent.join(folder).is_file() {
            continue;
        }
        let to = parent.join(folder).join(name);
        if !to.exists() && taken.insert(to.clone()) {
            steps.push(Step::Move {
                from: from.clone(),
                to,
            });
        }
    }
    Ok(steps)
}

fn duplicates(files: &[PathBuf]) -> Result<Vec<PathBuf>> {
    Ok(find_duplicates(files)
        .map_err(unavailable)?
        .into_iter()
        .flat_map(|group| group.into_iter().skip(1))
        .collect())
}

fn gathered_text(files: &[PathBuf]) -> String {
    let mut text = String::new();
    for file in files {
        let body = match ingest_file(file) {
            IngestOutcome::Extracted(Extracted::Text(body)) => body,
            _ => continue,
        };
        if body.trim().is_empty() || text.len() + body.len() > MAX_COPY {
            continue;
        }
        if !text.is_empty() {
            text.push_str("\n\n");
        }
        text.push_str(body.trim());
        text.push('\n');
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::bridge_for;

    fn tree(root: &Path) -> Vec<(PathBuf, Vec<u8>)> {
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
    fn real_wav_drop_creates_ucs_and_release_files_and_undo_preserves_sources() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        let root = dir.path().join("My Track");
        fs::create_dir(&root).unwrap();
        let source = root.join("Master.wav");
        let mut wav = hound::WavWriter::create(
            &source,
            hound::WavSpec {
                channels: 2,
                sample_rate: 8000,
                bits_per_sample: 16,
                sample_format: hound::SampleFormat::Int,
            },
        )
        .unwrap();
        for n in 0..(8000 * 33) {
            let x = (20000.0 * (std::f64::consts::TAU * n as f64 / 160.0).sin()) as i16;
            wav.write_sample(x).unwrap();
            wav.write_sample(x).unwrap();
        }
        wav.finalize().unwrap();
        fs::copy(&source, root.join("KickPunch128.wav")).unwrap();
        let guarded = root.join("Ableton Live").join("private.wav");
        fs::create_dir_all(guarded.parent().unwrap()).unwrap();
        fs::copy(&source, &guarded).unwrap();
        let files = bridge.grant_drop([root.clone(), guarded.clone()]).unwrap();
        let before = tree(&root);
        let safe = fs::read(&guarded).unwrap();
        let plan = bridge.drop_plan(&files).unwrap();
        assert_eq!(
            plan.offers
                .iter()
                .take(2)
                .map(|o| o.action)
                .collect::<Vec<_>>(),
            ["ucs_organize", "release_pack"]
        );
        let ucs = bridge.job_run(&files, "ucs_organize", &[], None).unwrap();
        assert_eq!(ucs.count, 5);
        assert_eq!(
            fs::read(
                ucs.folder
                    .join("01_Drums/MUSCDrum_KickPunch128_MyTrack.wav")
            )
            .unwrap(),
            fs::read(&source).unwrap()
        );
        assert!(
            ucs.folder
                .join("07_Master_Refs/DSGNMisc_Master_MyTrack.wav")
                .exists()
        );
        assert!(ucs.folder.join("00 - Sample Search.html").is_file());
        assert!(ucs.folder.join("_UCS_Rename_Undo_Log.csv").is_file());
        assert!(
            fs::read_to_string(ucs.folder.join("00 - Sample Index.csv"))
                .unwrap()
                .contains(",MUSCDrum,128,MyTrack")
        );
        assert_eq!(bridge.job_folder(ucs.job).unwrap(), ucs.folder);
        let release = bridge
            .job_run_localized(&files, "release_pack", &[], None, "pt-PT")
            .unwrap();
        assert!(release.copy.contains("Sonoridade integrada:"));
        assert!(
            release
                .copy
                .contains("Graves em mono <120 Hz: no intervalo (1,00)")
        );
        assert!(release.folder.join("3000.jpg").is_file());
        for seconds in [15, 30] {
            assert_eq!(
                hound::WavReader::open(release.folder.join(format!("{seconds}s.wav")))
                    .unwrap()
                    .duration(),
                seconds * 8_000
            );
        }
        assert_eq!(bridge.job_undo(release.job).unwrap(), 4);
        assert_eq!(bridge.job_undo(ucs.job).unwrap(), 5);
        assert!(!release.folder.exists());
        assert!(!ucs.folder.exists());
        assert_eq!(tree(&root), before);
        assert_eq!(fs::read(&guarded).unwrap(), safe);
        assert!(
            bridge
                .job_run(&[guarded], "ucs_organize", &[], None)
                .is_err()
        );
    }

    #[test]
    fn dropped_folder_offers_jobs_that_undo_to_byte_identical_originals() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        let root = dir.path().join("messy");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("caption.txt"), "New drop on Friday").unwrap();
        fs::write(root.join("logo.png"), [137u8, 80, 78, 71, 0]).unwrap();
        fs::write(root.join("logo copy.png"), [137u8, 80, 78, 71, 0]).unwrap();
        let paths = [root.clone()];
        assert!(bridge.drop_plan(&paths).is_err());

        let paths = bridge.grant_drop(paths).unwrap();
        let before = tree(&paths[0]);
        let plan = bridge.drop_plan(&paths).unwrap();
        let actions: Vec<_> = plan.offers.iter().map(|offer| offer.action).collect();
        assert_eq!(actions, ["asset_prep", "brand_fix", "deliverables"]);
        for action in ["duplicates", "sort", "text", "list"] {
            let result = bridge.job_run(&paths, action, &[], None).unwrap();
            assert!(!result.copy.is_empty());
            assert_ne!(tree(&paths[0]), before, "{action}");
            bridge.job_undo(result.job).unwrap();
            assert_eq!(tree(&paths[0]), before, "{action}");
        }
        assert!(bridge.job_run(&paths, "delete", &[], None).is_err());
    }

    #[test]
    fn a_file_named_like_a_sort_folder_still_undoes() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        let root = dir.path().join("messy");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("Documents"), "a file").unwrap();
        fs::write(root.join("notes.txt"), "notes").unwrap();
        let paths = bridge.grant_drop([root]).unwrap();
        let before = tree(&paths[0]);
        let job = bridge.job_run(&paths, "sort", &[], None).unwrap().job;
        bridge.job_undo(job).unwrap();
        assert_eq!(tree(&paths[0]), before);
    }

    #[test]
    fn approving_the_listed_files_leaves_later_arrivals_alone() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        let root = dir.path().join("messy");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("notes.txt"), "notes").unwrap();
        let paths = bridge.grant_drop([root.clone()]).unwrap();
        let listed = bridge.drop_plan(&paths).unwrap().files;
        fs::write(root.join("later.txt"), "later").unwrap();
        bridge.job_run(&listed, "sort", &[], None).unwrap();
        assert!(root.join("later.txt").is_file());
        assert!(!root.join("notes.txt").exists());
    }

    #[test]
    fn latest_job_waits_for_a_running_job() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        std::thread::scope(|scope| {
            let running = bridge.jobs.lock().unwrap();
            let latest = scope.spawn(|| bridge.job_latest().unwrap());
            std::thread::sleep(std::time::Duration::from_millis(100));
            assert!(!latest.is_finished());
            drop(running);
            assert_eq!(latest.join().unwrap(), None);
        });
    }

    #[test]
    fn mixed_drop_saves_results_in_the_dropped_folder() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        let empty = dir.path().join("empty");
        fs::create_dir(&empty).unwrap();
        let notes = dir.path().join("notes.txt");
        fs::write(&notes, "notes").unwrap();
        let paths = bridge.grant_drop([empty, notes]).unwrap();
        let plan = bridge.drop_plan(&paths).unwrap();
        let result = bridge
            .job_run(&plan.files, "list", &[], plan.folder.as_deref())
            .unwrap();
        assert_eq!(result.folder, paths[0]);
        let sorted = bridge
            .job_run(&plan.files, "sort", &[], plan.folder.as_deref())
            .unwrap();
        assert_eq!(sorted.folder, paths[1].parent().unwrap());
        assert_eq!(bridge.job_folder(sorted.job).unwrap(), sorted.folder);
    }

    #[test]
    fn brand_memory_persists_without_repeats() {
        let dir = tempfile::tempdir().unwrap();
        let fact = |kind: &str, value: &str| BrandFact {
            kind: kind.into(),
            value: value.into(),
        };
        let bridge = bridge_for(dir.path());
        bridge
            .brand_memory(&[fact("color", "#112233"), fact("banned", "Guaranteed")])
            .unwrap();
        *bridge.brand.lock().unwrap() = None;
        let facts = bridge
            .brand_memory(&[fact("banned", "guaranteed")])
            .unwrap();
        assert_eq!(
            facts,
            [fact("color", "#112233"), fact("banned", "Guaranteed")]
        );
    }

    #[test]
    fn asset_prep_job_forwards_the_locale_to_the_preview_and_export() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        let photo = dir.path().join("la-luna.png");
        fs::write(&photo, include_bytes!("../../../editions/carlos/icon.png")).unwrap();
        let paths = bridge.grant_drop([photo]).unwrap();
        let result = bridge
            .job_run_localized(&paths, "asset_prep", &[], None, "es-ES")
            .unwrap();
        assert_eq!(
            result.copy,
            "Una mirada más cercana a la luna.\nEn primer plano: la luna.\nla luna, al detalle."
        );
        assert_eq!(
            fs::read_to_string(result.folder.join("caption-and-hooks.txt")).unwrap(),
            result.copy
        );
    }

    #[test]
    fn exports_from_the_approved_drop_with_saved_brand_memory_and_persistent_undo() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        let root = dir.path().join("incoming");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("copy.txt"), "Guaranteed returns. Open on Friday.").unwrap();
        fs::write(
            root.join("statement.csv"),
            "Date,Description,Amount,Currency,Use\n2026-11-02,Sale,30.00,EUR,Business\n",
        )
        .unwrap();
        let original = tree(&root);
        bridge
            .brand_memory(&[BrandFact {
                kind: "banned".into(),
                value: "guaranteed returns".into(),
            }])
            .unwrap();
        let paths = bridge.grant_drop([root.clone()]).unwrap();
        let plan = bridge.drop_plan(&paths).unwrap();
        assert!(
            plan.offers
                .iter()
                .any(|offer| offer.action == "money_clean")
        );
        assert!(plan.offers.iter().any(|offer| offer.action == "brand_fix"));
        assert_eq!(
            plan.offers
                .iter()
                .map(|offer| offer.action)
                .collect::<Vec<_>>(),
            ["money_clean", "brand_fix", "deliverables"]
        );
        for (action, folders, count) in [
            ("deliverables", "deliverables", 5),
            ("money_clean", "money", 3),
            ("brand_fix", "brand-safe", 4),
        ] {
            let result = bridge
                .job_run(&plan.files, action, &[], plan.folder.as_deref())
                .unwrap();
            assert_eq!(result.folder, root.join(folders));
            assert_eq!(result.count, count);
            assert!(!result.copy.is_empty());
            assert_eq!(
                bridge.job_latest().unwrap(),
                Some((result.job, result.folder.clone()))
            );
            assert_eq!(bridge.job_folder(result.job).unwrap(), result.folder);
            if action == "brand_fix" {
                let copy = fs::read_to_string(result.folder.join("copy-brand-safe.txt")).unwrap();
                assert_eq!(copy, "Open on Friday.");
            }
            assert_eq!(bridge.job_undo(result.job).unwrap(), count);
            assert!(!result.folder.exists());
            assert_eq!(tree(&root), original);
        }
    }
}
