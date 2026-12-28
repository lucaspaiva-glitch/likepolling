use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use pocket_bot_core::{
    brain::{AbiData, BrainReader, refresh},
    brand_book::{BrandBook, BrandStore, ExportMode, PartnerMemoryEntry, finish_export},
    crypto::new_local_key,
    ingest::{IngestOutcome, ingest_file, scan_files},
    license::{self, LicenseError, LicenseStatus},
    net::{ApiError, BrainApiClient, api_url},
    organize::{MoveJournal, OrganizePlan, move_to_trash, preview},
    persona::{PartnerCard, PersonaId},
    platform::{KeyStore, LocalKey, TrashAdapter},
    voice::{
        SherpaKokoroTtsBoundary, TtsEngine, TtsError, TtsStatus, TtsSynthesisResult,
        UnavailableVoice, VoiceEngine,
    },
};
use serde::Serialize;
use serde_json::{Value, json};

mod jobs;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod watch;

pub use jobs::{DropPlan, JobResult, Offer};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub use watch::FolderWatch;

const KEY_ID: &str = "brand-book-v1";
const LICENSE_KEY_ID: &str = "license-receipt-v1";
const BRAIN_FILE: &str = "pocket-brain.sqlite";
const BRAIN_REFRESH_FILE: &str = "pocket-brain-refresh.sqlite";
const BRAIN_REFRESH_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);
const JOURNAL_FILE: &str = "moves.sqlite";
const MAX_FILES: usize = 128;
const MAX_EXPORT_SIZE: usize = 16 * 1024 * 1024;
type Result<T> = std::result::Result<T, String>;

fn unavailable<T>(_: T) -> String {
    "Could not finish that local action.".into()
}

pub struct Bridge {
    data: PathBuf,
    resource_brain: Option<PathBuf>,
    downloads: Option<PathBuf>,
    keys: Box<dyn KeyStore>,
    trash: Box<dyn TrashAdapter>,
    brand: Mutex<Option<BrandStore>>,
    /// Held while a job runs or undoes, so a half-journaled job is never offered for Undo.
    jobs: Mutex<()>,
    tts: Box<dyn TtsEngine>,
    activating: AtomicBool,
    files: Mutex<HashSet<PathBuf>>,
    folders: Mutex<HashSet<PathBuf>>,
    plans: Mutex<BTreeMap<PathBuf, OrganizePlan>>,
    selected_brain: Mutex<Option<PathBuf>>,
    brain_refresh_attempt: Mutex<Option<Instant>>,
    _workspace_lock: fs::File,
}

#[derive(Serialize)]
pub struct IntakeItem {
    pub path: PathBuf,
    pub name: String,
    pub revision: String,
    pub outcome: IngestOutcome,
}

impl Bridge {
    pub fn new(
        data: PathBuf,
        resource_brain: Option<PathBuf>,
        downloads: Option<PathBuf>,
        keys: Box<dyn KeyStore>,
        trash: Box<dyn TrashAdapter>,
    ) -> Result<Self> {
        fs::create_dir_all(&data).map_err(unavailable)?;
        let data = data.canonicalize().map_err(unavailable)?;
        // SQLite refuses symlinked paths, and Android reaches app storage through /data/user/0.
        let resource_brain = resource_brain.map(|brain| {
            let dir = brain.parent().and_then(|dir| dir.canonicalize().ok());
            match (dir, brain.file_name()) {
                (Some(dir), Some(name)) => dir.join(name),
                _ => brain,
            }
        });
        let workspace_lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(data.join("workspace.lock"))
            .map_err(unavailable)?;
        workspace_lock
            .try_lock()
            .map_err(|_| "The Pocket Bot workspace is already open.")?;
        let tts = Box::new(SherpaKokoroTtsBoundary::new(&data, None));
        Ok(Self {
            data,
            resource_brain,
            downloads,
            keys,
            trash,
            brand: Mutex::new(None),
            jobs: Mutex::new(()),
            tts,
            activating: AtomicBool::new(false),
            files: Mutex::new(HashSet::new()),
            folders: Mutex::new(HashSet::new()),
            plans: Mutex::new(BTreeMap::new()),
            selected_brain: Mutex::new(None),
            brain_refresh_attempt: Mutex::new(None),
            _workspace_lock: workspace_lock,
        })
    }

    fn with_brand<T>(&self, action: impl FnOnce(&mut BrandStore) -> Result<T>) -> Result<T> {
        let mut slot = self.brand.lock().map_err(unavailable)?;
        if slot.is_none() {
            let path = self.data.join("brand-book.sqlite");
            let key = match self
                .keys
                .load(KEY_ID)
                .map_err(|_| "System key store is unavailable.")?
            {
                Some(key) => key,
                None if path.exists() => {
                    return Err("The encrypted Brand Book key is unavailable.".into());
                }
                None => {
                    let key = new_local_key().map_err(unavailable)?;
                    self.keys
                        .store(KEY_ID, &key)
                        .map_err(|_| "System key store is unavailable.")?;
                    key
                }
            };
            let store = BrandStore::open(&path, &key)
                .map_err(|_| "The encrypted Brand Book could not be opened.")?;
            *slot = Some(store);
        }
        action(
            slot.as_mut()
                .ok_or_else(|| "The encrypted Brand Book could not be opened.".to_string())?,
        )
    }

    pub fn license_status(&self) -> std::result::Result<LicenseStatus, LicenseError> {
        let Some(key) = self.license_device_key()? else {
            return Ok(LicenseStatus::default());
        };
        self.read_license_status(&key)
    }

    fn license_device_key(&self) -> std::result::Result<Option<LocalKey>, LicenseError> {
        self.keys
            .load(LICENSE_KEY_ID)
            .map_err(|_| LicenseError::Storage)
    }

    fn read_license_status(
        &self,
        key: &LocalKey,
    ) -> std::result::Result<LicenseStatus, LicenseError> {
        self.with_brand(|store| store.license_status(key).map_err(unavailable))
            .map_err(|_| LicenseError::Storage)
    }

    pub async fn license_activate(
        &self,
        key: &str,
    ) -> std::result::Result<LicenseStatus, LicenseError> {
        struct ActivationGuard<'a>(&'a AtomicBool);
        impl Drop for ActivationGuard<'_> {
            fn drop(&mut self) {
                self.0.store(false, Ordering::Release);
            }
        }
        self.activating
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .map_err(|_| LicenseError::Busy)?;
        let _guard = ActivationGuard(&self.activating);
        let device_key = match self.license_device_key()? {
            Some(key) => {
                let status = self.read_license_status(&key)?;
                if status.unlocked {
                    return Ok(status);
                }
                key
            }
            None => {
                self.with_brand(|_| Ok(()))
                    .map_err(|_| LicenseError::Storage)?;
                let key = new_local_key().map_err(|_| LicenseError::Storage)?;
                self.keys
                    .store_device_local(LICENSE_KEY_ID, &key)
                    .map_err(|_| LicenseError::Storage)?;
                key
            }
        };
        license::activate(
            key,
            &device_key,
            || {
                self.with_brand(|store| {
                    store
                        .prepare_license_receipt(&device_key)
                        .map_err(unavailable)
                })
                .map_err(|_| LicenseError::Storage)
            },
            |receipt| {
                self.with_brand(|store| {
                    store
                        .save_license_receipt(receipt, &device_key)
                        .map_err(unavailable)
                })
                .map_err(|_| LicenseError::Storage)
            },
        )
        .await?;
        self.read_license_status(&device_key)
    }

    pub fn require_license(&self) -> Result<()> {
        match self.license_status() {
            Ok(status) if status.unlocked => Ok(()),
            Ok(_) => Err("Activate Pocket Bot first.".into()),
            Err(_) => Err("Secure storage is unavailable on this device.".into()),
        }
    }

    pub fn brand_book_load(&self) -> Result<Option<Value>> {
        self.with_brand(|store| store.load_workspace().map_err(unavailable))
    }

    pub fn personas_list(&self) -> Vec<PartnerCard> {
        vec![PersonaId::locked_edition().card()]
    }

    pub fn persona_get(&self) -> Result<PersonaId> {
        Ok(PersonaId::locked_edition())
    }

    pub fn persona_set(&self, persona: PersonaId) -> Result<PersonaId> {
        let edition = PersonaId::locked_edition();
        if persona != edition {
            return Err(format!(
                "This Pocket Bot edition is locked to {}.",
                edition.card().display_name
            ));
        }
        Ok(persona)
    }

    pub fn partner_memory_list(&self) -> Result<Vec<PartnerMemoryEntry>> {
        self.with_brand(|store| store.partner_memory_list().map_err(unavailable))
    }

    pub fn partner_memory_upsert(&self, entry: PartnerMemoryEntry) -> Result<PartnerMemoryEntry> {
        self.with_brand(|store| match store.partner_memory_upsert(entry) {
            Err(error @ pocket_bot_core::brand_book::BrandStoreError::InvalidMemory) => {
                Err(error.to_string())
            }
            result => result.map_err(unavailable),
        })
    }

    pub fn partner_memory_delete(&self, id: &str) -> Result<bool> {
        self.with_brand(|store| store.partner_memory_delete(id).map_err(unavailable))
    }

    pub fn with_tts_engine(mut self, tts: Box<dyn TtsEngine>) -> Self {
        self.tts = tts;
        self
    }

    pub fn tts_status(&self) -> TtsStatus {
        self.tts.status()
    }

    pub fn tts_set_enabled(&self, enabled: bool) -> Result<TtsStatus> {
        self.tts
            .set_enabled(enabled)
            .map_err(|error| error.to_string())
    }

    pub fn tts_speak(&self, text: &str) -> Result<Option<TtsSynthesisResult>> {
        let persona = self.persona_get()?;
        match self.tts.synthesize_for_persona(persona, text) {
            Ok(result) => Ok(Some(result)),
            Err(TtsError::Stopped) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    pub fn tts_stop(&self) {
        self.tts.stop_barge_in();
    }

    pub fn brand_book_save(
        &self,
        workspace: &Value,
        books: &BTreeMap<String, BrandBook>,
    ) -> Result<()> {
        self.with_brand(|store| store.save_workspace(workspace, books).map_err(unavailable))
    }

    pub fn brand_book_export_md(
        &self,
        name: &str,
        kind: &str,
        book: &BrandBook,
        enterprise: bool,
        rendered: Option<String>,
    ) -> Result<String> {
        let mode = if enterprise {
            ExportMode::Enterprise
        } else {
            ExportMode::Default
        };
        let generated = match kind {
            "brand-book" => BrandBook::export_markdown,
            "creative-brief" => BrandBook::export_creative_brief,
            "creator-brief" => BrandBook::export_branded_content_brief,
            _ => return Err("That export type is unavailable.".into()),
        };
        let text = rendered.map_or_else(
            || generated(book, mode),
            |rendered| finish_export(rendered, mode),
        );
        self.save_markdown(name, kind, &text)
    }

    pub fn save_markdown(&self, name: &str, kind: &str, text: &str) -> Result<String> {
        let dir = self
            .downloads
            .as_ref()
            .ok_or("Downloads is unavailable on this device.")?;
        if text.len() > MAX_EXPORT_SIZE {
            return Err("That export is too large.".into());
        }
        let slug = |value: &str| -> String {
            value
                .chars()
                .take(70)
                .flat_map(char::to_lowercase)
                .map(|c| {
                    if c.is_alphanumeric() || c == '-' {
                        c
                    } else {
                        '-'
                    }
                })
                .collect::<String>()
                .trim_matches('-')
                .to_owned()
        };
        let name = slug(name);
        let kind = slug(kind);
        let stem = format!(
            "{}-{}",
            if name.is_empty() {
                "your-project"
            } else {
                &name
            },
            if kind.is_empty() { "export" } else { &kind }
        );
        for i in 1..=1000 {
            let filename = if i == 1 {
                format!("{stem}.md")
            } else {
                format!("{stem}-{i}.md")
            };
            match OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(dir.join(&filename))
            {
                Ok(mut file) => {
                    file.write_all(text.as_bytes()).map_err(unavailable)?;
                    return Ok(filename);
                }
                Err(err) if err.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(err) => return Err(unavailable(err)),
            }
        }
        Err("There are too many exports with this name.".into())
    }

    /// Only call for paths supplied by the host's native picker or drag/drop.
    pub fn grant_files(&self, paths: impl IntoIterator<Item = PathBuf>) -> Result<Vec<PathBuf>> {
        let mut grants = self.files.lock().map_err(unavailable)?;
        let mut approved = vec![];
        for path in paths.into_iter().take(MAX_FILES) {
            if let Ok(path) = self.selected_path(&path, false) {
                grants.insert(path.clone());
                approved.push(path);
            }
        }
        Ok(approved)
    }

    /// Only call for a folder chosen in the host's native picker.
    pub fn grant_folder(&self, path: &Path) -> Result<PathBuf> {
        let path = self.selected_path(path, true)?;
        if self.data.starts_with(&path) {
            return Err("Choose a folder that does not contain Pocket Bot's own data.".into());
        }
        self.folders
            .lock()
            .map_err(unavailable)?
            .insert(path.clone());
        Ok(path)
    }

    fn selected_path(&self, path: &Path, is_folder: bool) -> Result<PathBuf> {
        let meta = fs::symlink_metadata(path).map_err(unavailable)?;
        let canonical = path.canonicalize().map_err(unavailable)?;
        if canonical.starts_with(&self.data)
            || if is_folder {
                !meta.is_dir()
            } else {
                !meta.is_file()
            }
        {
            return Err("That path is not available to Pocket Bot.".into());
        }
        Ok(canonical)
    }

    fn require_folder(&self, root: &Path) -> Result<PathBuf> {
        let root = self.selected_path(root, true)?;
        if !self.folders.lock().map_err(unavailable)?.contains(&root) {
            return Err("Choose this folder before using its files.".into());
        }
        Ok(root)
    }

    fn require_file(&self, path: &Path) -> Result<PathBuf> {
        let canonical = self.selected_path(path, false)?;
        let granted = self.files.lock().map_err(unavailable)?.contains(&canonical)
            || self
                .folders
                .lock()
                .map_err(unavailable)?
                .iter()
                .any(|dir| canonical.starts_with(dir));
        if !granted {
            return Err("Choose this file before opening it.".into());
        }
        Ok(canonical)
    }

    pub fn ingest_paths(&self, paths: &[PathBuf]) -> Result<Vec<IntakeItem>> {
        let mut picks = vec![];
        for path in paths.iter().take(MAX_FILES) {
            if path.is_dir() {
                let root = self.require_folder(path)?;
                picks.extend(
                    scan_files(&root)
                        .map_err(unavailable)?
                        .into_iter()
                        .take(MAX_FILES - picks.len()),
                );
            } else {
                picks.push(self.require_file(path)?);
            }
            if picks.len() == MAX_FILES {
                break;
            }
        }
        Ok(picks
            .into_iter()
            .map(|path| {
                let name = path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned();
                let revision = fs::metadata(&path)
                    .map(|meta| format!("{}:{:?}", meta.len(), meta.modified().ok()))
                    .unwrap_or_default();
                let outcome = ingest_file(&path);
                IntakeItem {
                    path,
                    name,
                    revision,
                    outcome,
                }
            })
            .collect())
    }

    pub fn read_pdf(&self, path: &Path) -> Result<Vec<u8>> {
        let path = self.require_file(path)?;
        if !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
        {
            return Err("Choose a PDF file.".into());
        }
        Self::read_preview(&path, MAX_EXPORT_SIZE, "This PDF is too large to preview.")
    }

    pub fn read_audio(&self, path: &Path) -> Result<Vec<u8>> {
        let path = self.require_file(path)?;
        if !path.extension().is_some_and(|ext| {
            ["wav", "mp3", "flac"]
                .iter()
                .any(|allowed| ext.eq_ignore_ascii_case(allowed))
        }) {
            return Err("Choose a WAV, MP3 or FLAC file.".into());
        }
        Self::read_preview(
            &path,
            64 * 1024 * 1024,
            "This audio file is too large to measure.",
        )
    }

    fn read_preview(path: &Path, limit: usize, too_large: &str) -> Result<Vec<u8>> {
        let mut bytes = vec![];
        fs::File::open(path)
            .map_err(unavailable)?
            .take(limit as u64 + 1)
            .read_to_end(&mut bytes)
            .map_err(unavailable)?;
        if bytes.len() > limit {
            return Err(too_large.into());
        }
        Ok(bytes)
    }

    pub fn organize_preview(&self, root: &Path) -> Result<Value> {
        let root = self.require_folder(root)?;
        let plan = preview(&root).map_err(unavailable)?;
        let result = serde_json::to_value(&plan).map_err(unavailable)?;
        self.plans.lock().map_err(unavailable)?.insert(root, plan);
        Ok(result)
    }

    pub fn organize_apply(&self, root: &Path) -> Result<usize> {
        let root = self.require_folder(root)?;
        let plan = self
            .plans
            .lock()
            .map_err(unavailable)?
            .remove(&root)
            .ok_or("Preview this folder before applying moves.")?;
        MoveJournal::open(&self.data.join(JOURNAL_FILE), &root)
            .map_err(unavailable)?
            .apply(&plan)
            .map_err(|_| {
                "Could not complete the moves. Use Undo to restore any moves that finished.".into()
            })
    }

    pub fn organize_undo(&self, root: &Path) -> Result<usize> {
        let root = self.require_folder(root)?;
        self.plans.lock().map_err(unavailable)?.remove(&root);
        MoveJournal::open(&self.data.join(JOURNAL_FILE), &root)
            .map_err(unavailable)?
            .undo_last_batch()
            .map_err(|_| "Could not undo the moves. No files were overwritten.".into())
    }

    pub fn organize_trash(&self, root: &Path, path: &Path) -> Result<()> {
        let root = self.require_folder(root)?;
        move_to_trash(&root, path, self.trash.as_ref())
            .map_err(|_| "Trash is unavailable for that file. Pocket Bot did not delete it.".into())
    }

    fn brain_path(&self) -> Result<Option<PathBuf>> {
        let selected = self.selected_brain.lock().map_err(unavailable)?.clone();
        let local = self.data.join(BRAIN_FILE);
        Ok(selected
            .or_else(|| local.is_file().then_some(local))
            .or_else(|| self.resource_brain.clone().filter(|p| p.is_file())))
    }

    pub fn claim_brain_refresh(&self) -> Option<PathBuf> {
        let mut attempt = self.brain_refresh_attempt.try_lock().ok()?;
        if attempt.is_some_and(|at| at.elapsed() < BRAIN_REFRESH_INTERVAL) {
            return None;
        }
        *attempt = Some(Instant::now());
        Some(self.data.join(BRAIN_REFRESH_FILE))
    }

    pub fn select_brain(&self, path: &Path) -> Result<()> {
        let path = self.selected_path(path, false)?;
        BrainReader::open(&path)
            .and_then(|brain| brain.metadata())
            .map_err(|_| "This is not a Like Polling offline brain bundle.")?;
        *self.selected_brain.lock().map_err(unavailable)? = Some(path);
        Ok(())
    }

    pub fn brain_status(&self) -> Result<Value> {
        let path = self.brain_path()?;
        let refresh = refresh::open_cache(&self.data.join(BRAIN_REFRESH_FILE)).ok();
        let refreshed_at = refresh
            .as_ref()
            .and_then(|db| db.metadata().ok())
            .and_then(|mut meta| meta.remove("last_updated_at").flatten());
        let Some(path) = path else {
            if let Some(at) = refreshed_at {
                return Ok(json!({"available": true, "metadata": {"last_updated_at": at}}));
            }
            return Ok(json!({"available": false}));
        };
        let mut metadata = open_brain(&path)?.metadata().map_err(unavailable)?;
        if let Some(at) = refreshed_at {
            metadata.insert("last_updated_at".into(), Some(at));
        }
        Ok(json!({"available": true, "metadata": metadata}))
    }

    pub fn brain_query(
        &self,
        query: &str,
        domain: Option<&str>,
        country: Option<&str>,
        dataset: Option<&str>,
    ) -> Result<Value> {
        let path = self.brain_path()?;
        let refresh_path = self.data.join(BRAIN_REFRESH_FILE);
        if let Some(dataset) = dataset {
            let Some(path) = path else {
                return Ok(json!({"available": false, "documents": []}));
            };
            let brain = open_brain(&path)?;
            let data = match dataset {
                "mep_templates" => AbiData::MepTemplates,
                "stage_gate_scorecards" => AbiData::StageGateScorecards,
                "abi_category_tracker" => AbiData::CategoryTracker,
                "abi_opportunity_mapping" => AbiData::OpportunityMapping,
                "v_category_tracker_brands" => AbiData::CategoryTrackerBrands,
                "v_category_tracker_entities" => AbiData::CategoryTrackerEntities,
                "v_opportunity_youtube_categories" => AbiData::OpportunityYoutubeCategories,
                "v_opportunity_countries" => AbiData::OpportunityCountries,
                _ => return Err("That offline dataset is unavailable.".into()),
            };
            let rows = brain.abi_rows(data, 30).map_err(unavailable)?;
            return Ok(json!({"available": rows.is_some(), "rows": rows.unwrap_or_default()}));
        }
        let docs = if let Some(path) = path {
            open_brain(&path)?
                .search_with_refresh(&path, &refresh_path, query, domain, country, 10)
                .map_err(unavailable)?
        } else {
            let Ok(docs) = refresh::open_cache(&refresh_path)
                .and_then(|db| db.search(query, domain, country, 10))
            else {
                return Ok(json!({"available": false, "documents": []}));
            };
            docs
        };
        Ok(json!({"available": true, "documents": docs}))
    }
}

fn open_brain(path: &Path) -> Result<BrainReader> {
    BrainReader::open(path).map_err(|_| "This offline brain bundle cannot be read.".into())
}

pub async fn net_fetch_v1(endpoint: &str) -> Result<Value> {
    api_url(endpoint).map_err(|_| "Choose a Like Polling versioned API endpoint.")?;
    let body = BrainApiClient::new()
        .map_err(unavailable)?
        .get_bytes(endpoint)
        .await
        .map_err(|err| match err {
            ApiError::ResponseTooLarge => err.to_string(),
            _ => "Live Like Polling data is unavailable. Use the offline brain.".into(),
        })?;
    serde_json::from_slice(&body).map_err(|_| "The live response was not readable.".into())
}

pub fn voice_status() -> Value {
    json!({"available": UnavailableVoice.available(), "milestone": 2})
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use pocket_bot_core::{
        ingest::Extracted,
        platform::testing::{DirectoryTrash, MemoryKeyStore},
    };

    pub(crate) fn bridge_for(root: &Path) -> Bridge {
        let trash = root.join("trash");
        fs::create_dir_all(&trash).unwrap();
        Bridge::new(
            root.join("app"),
            None,
            Some(root.to_owned()),
            Box::new(MemoryKeyStore::default()),
            Box::new(DirectoryTrash(trash)),
        )
        .unwrap()
    }

    #[test]
    fn locked_edition_keeps_memory_and_brand_book() {
        use pocket_bot_core::{brand_book::MemoryCategory, persona::validate_no_private_data};

        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        let workspace = json!({"books": {"personal": {"items": []}}});
        bridge
            .brand_book_save(&workspace, &BTreeMap::new())
            .unwrap();
        let edition = PersonaId::locked_edition();
        assert_eq!(bridge.persona_get().unwrap(), edition);
        let cards = bridge.personas_list();
        assert_eq!(cards.len(), 1);
        let card = &cards[0];
        assert_eq!(card.id, edition);
        validate_no_private_data(card).unwrap();
        assert!(bridge.partner_memory_list().unwrap().is_empty());
        let note = PartnerMemoryEntry {
            id: "shared".into(),
            category: MemoryCategory::Rule,
            content: "Compare against the original".into(),
            confidence: 1.0,
            updated_at: 1,
        };
        bridge.partner_memory_upsert(note.clone()).unwrap();
        assert_eq!(bridge.persona_set(edition).unwrap(), edition);
        for other in PersonaId::all().into_iter().filter(|id| *id != edition) {
            assert_eq!(
                bridge.persona_set(other).unwrap_err(),
                format!(
                    "This Pocket Bot edition is locked to {}.",
                    card.display_name
                )
            );
            assert_eq!(bridge.persona_get().unwrap(), edition);
            assert_eq!(bridge.partner_memory_list().unwrap(), vec![note.clone()]);
            assert_eq!(bridge.brand_book_load().unwrap(), Some(workspace.clone()));
        }
        assert!(bridge.partner_memory_delete(&note.id).unwrap());
        assert!(bridge.partner_memory_list().unwrap().is_empty());
    }

    #[test]
    fn spoken_replies_use_only_the_locked_voice() {
        use pocket_bot_core::{
            persona::VoiceProfile,
            voice::{KokoroBackend, TtsAudioFormat},
        };

        struct Backend;

        impl KokoroBackend for Backend {
            fn ensure_model_cached(&self, _: &Path) -> std::result::Result<(), TtsError> {
                Ok(())
            }

            fn speak_shared(
                &self,
                _: &Path,
                profile: &VoiceProfile,
                text: &str,
                _: TtsAudioFormat,
                _: &AtomicBool,
            ) -> std::result::Result<(), TtsError> {
                let locked = PersonaId::locked_edition().card().voice_profile;
                assert_eq!(profile.voice_id, locked.voice_id);
                assert_eq!(profile.speaker_id, locked.speaker_id);
                assert_eq!(profile.speed, locked.speed);
                assert_eq!(text, "Check the voice.");
                Ok(())
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path()).with_tts_engine(Box::new(
            SherpaKokoroTtsBoundary::new(dir.path(), Some(Box::new(Backend))),
        ));
        let locked = bridge.persona_get().unwrap();
        assert!(
            bridge
                .persona_set(
                    PersonaId::all()
                        .into_iter()
                        .find(|id| *id != locked)
                        .unwrap()
                )
                .is_err()
        );
        assert_eq!(
            bridge.tts_speak("Check the voice.").unwrap_err(),
            TtsError::Disabled.to_string()
        );
        bridge.tts_set_enabled(true).unwrap();
        assert_eq!(
            bridge.tts_speak(" ").unwrap_err(),
            TtsError::Empty.to_string()
        );
        assert_eq!(
            bridge
                .tts_speak("Check the voice.")
                .unwrap()
                .unwrap()
                .persona,
            locked
        );
    }

    #[test]
    fn workspace_has_one_owner_until_the_bridge_is_dropped() {
        let dir = tempfile::tempdir().unwrap();
        let first = bridge_for(dir.path());
        let open = || {
            Bridge::new(
                dir.path().join("app"),
                None,
                None,
                Box::new(MemoryKeyStore::default()),
                Box::new(DirectoryTrash(dir.path().join("trash"))),
            )
        };
        assert_eq!(
            open().err().as_deref(),
            Some("The Pocket Bot workspace is already open.")
        );
        drop(first);
        assert!(open().is_ok());
    }

    #[test]
    fn workspace_round_trips_encrypted_and_exports_even_without_fields() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        assert_eq!(bridge.brand_book_load().unwrap(), None);
        let workspace =
            json!({"books":{"personal":{"items":[],"private":"draft not in plaintext"}}});
        let book = BrandBook {
            name: "A Brand".into(),
            ..Default::default()
        };
        bridge
            .brand_book_save(
                &workspace,
                &BTreeMap::from([("personal".into(), book.clone())]),
            )
            .unwrap();
        assert_eq!(bridge.brand_book_load().unwrap(), Some(workspace));
        let db = fs::read(dir.path().join("app/brand-book.sqlite")).unwrap();
        assert!(
            !db.windows(22)
                .any(|bytes| bytes == b"draft not in plaintext")
        );
        assert!(!db.starts_with(b"SQLite format 3"));

        let first = bridge
            .brand_book_export_md(
                "../A Brand",
                "brand-book",
                &book,
                false,
                Some("Diagnosis · RTB".into()),
            )
            .unwrap();
        let second = bridge
            .brand_book_export_md(
                "../A Brand",
                "brand-book",
                &book,
                true,
                Some("Diagnosis · RTB".into()),
            )
            .unwrap();
        assert_ne!(first, second);
        assert_eq!(
            fs::read_to_string(dir.path().join(first)).unwrap(),
            "project context · proof point"
        );
        assert_eq!(
            fs::read_to_string(dir.path().join(second)).unwrap(),
            "Diagnosis · RTB"
        );
        assert!(
            bridge
                .brand_book_export_md("A Brand", "unknown", &book, false, None)
                .is_err()
        );
        bridge
            .brand_book_save(&json!({"books":{}}), &BTreeMap::new())
            .unwrap();
        assert_eq!(bridge.brand_book_load().unwrap(), Some(json!({"books":{}})));
        assert!(
            bridge
                .with_brand(|store| Ok(store.load("personal").unwrap().is_none()))
                .unwrap()
        );
    }

    #[test]
    fn local_files_require_permission_and_moves_can_be_undone_or_sent_to_trash() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        let root = dir.path().join("picks");
        fs::create_dir(&root).unwrap();
        let index = root.join("00 - Sample Index.csv");
        fs::write(&index, "Filename,UCS,BPM,Pack\nOne.wav,AMBIENCE,124,Test\n").unwrap();
        assert!(bridge.ingest_paths(std::slice::from_ref(&index)).is_err());
        assert!(bridge.ingest_paths(&[]).unwrap().is_empty());
        assert!(bridge.organize_preview(&root).is_err());
        assert!(bridge.grant_folder(dir.path()).is_err());

        let root = bridge.grant_folder(&root).unwrap();
        let sources = bridge.ingest_paths(std::slice::from_ref(&root)).unwrap();
        assert!(matches!(
            sources[0].outcome,
            IngestOutcome::Extracted(Extracted::SampleIndex(_))
        ));
        fs::write(
            &index,
            "Filename,UCS,BPM,Pack\nOne.wav,AMBIENCE,124,Updated\n",
        )
        .unwrap();
        let updated = bridge.ingest_paths(std::slice::from_ref(&index)).unwrap();
        assert_ne!(sources[0].revision, updated[0].revision);
        assert!(bridge.organize_apply(&root).is_err());
        assert_eq!(
            bridge.organize_preview(&root).unwrap()["moves"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert!(index.is_file());
        assert_eq!(bridge.organize_apply(&root).unwrap(), 1);
        assert!(root.join("Documents/00 - Sample Index.csv").is_file());
        assert_eq!(bridge.organize_undo(&root).unwrap(), 1);
        assert_eq!(bridge.organize_undo(&root).unwrap(), 0);
        assert!(
            bridge
                .organize_trash(&root, &dir.path().join("outside.txt"))
                .is_err()
        );
        bridge.organize_trash(&root, &index).unwrap();
        assert!(dir.path().join("trash/00 - Sample Index.csv").is_file());
    }

    #[cfg(unix)]
    #[test]
    fn bundled_brain_opens_through_a_symlinked_directory() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("real");
        let link = dir.path().join("link");
        fs::create_dir(&real).unwrap();
        fs::write(real.join(BRAIN_FILE), []).unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let bridge = Bridge::new(
            dir.path().join("app"),
            Some(link.join(BRAIN_FILE)),
            None,
            Box::new(MemoryKeyStore::default()),
            Box::new(DirectoryTrash(dir.path().join("trash"))),
        )
        .unwrap();
        assert!(open_brain(&bridge.brain_path().unwrap().unwrap()).is_ok());
    }

    #[test]
    fn brain_missing_is_not_an_error_and_invalid_bundle_is_not_selected() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        assert_eq!(bridge.brain_status().unwrap(), json!({"available":false}));
        let invalid = dir.path().join("invalid.sqlite");
        fs::write(&invalid, "not a SQLite file").unwrap();
        assert!(bridge.select_brain(&invalid).is_err());
        assert_eq!(
            bridge.brain_query("offline", None, None, None).unwrap(),
            json!({"available":false,"documents":[]})
        );
        assert_eq!(voice_status(), json!({"available":false,"milestone":2}));
    }

    #[test]
    fn background_refresh_is_throttled_and_claims_only_the_public_cache_path() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = bridge_for(dir.path());
        assert_eq!(
            bridge.claim_brain_refresh(),
            Some(bridge.data.join("pocket-brain-refresh.sqlite"))
        );
        assert!(bridge.claim_brain_refresh().is_none());
        *bridge.brain_refresh_attempt.lock().unwrap() =
            Instant::now().checked_sub(BRAIN_REFRESH_INTERVAL);
        assert!(bridge.claim_brain_refresh().is_some());
        assert_eq!(bridge.brain_status().unwrap(), json!({"available":false}));
        assert!(!bridge.data.join("brand-book.sqlite").exists());
    }
}
