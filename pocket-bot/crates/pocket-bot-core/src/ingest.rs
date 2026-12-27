use std::{
    io::{self, Read},
    path::{Path, PathBuf},
};

use ignore::WalkBuilder;
use lofty::{
    file::{AudioFile, TaggedFileExt},
    prelude::Accessor,
    probe::Probe,
};
use serde::Serialize;
use thiserror::Error;

const TEXT_LIMIT: u64 = 16 * 1024 * 1024;
const SAMPLE_INDEX: &str = "00 - Sample Index.csv";

#[derive(Debug, Error)]
pub enum IngestError {
    #[error("Cannot read file: {0}")]
    Io(#[from] io::Error),
    #[error("Cannot scan folder: {0}")]
    Walk(#[from] ignore::Error),
    #[error("Cannot read sample index: {0}")]
    Csv(#[from] csv::Error),
    #[error("Cannot read JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Cannot read audio tags: {0}")]
    Audio(#[from] lofty::error::FileParseError),
    #[error("File exceeds the supported text size")]
    TooLarge,
    #[error("Sample index needs file, UCS, BPM, and pack columns")]
    MissingColumns,
    #[error("Invalid value in sample index at row {0}")]
    InvalidSample(usize),
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Sample {
    pub file: String,
    pub ucs: String,
    pub bpm: Option<f32>,
    pub pack: String,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct SampleLibrary(pub Vec<Sample>);

impl SampleLibrary {
    pub fn search(&self, ucs: Option<&str>, bpm: Option<f32>, pack: Option<&str>) -> Vec<&Sample> {
        let ucs = ucs.map(str::to_lowercase);
        let pack = pack.map(str::to_lowercase);
        self.0
            .iter()
            .filter(|sample| {
                ucs.as_ref()
                    .is_none_or(|s| sample.ucs.to_lowercase().contains(s))
                    && bpm.is_none_or(|b| sample.bpm.is_some_and(|value| (value - b).abs() < 0.01))
                    && pack
                        .as_ref()
                        .is_none_or(|s| sample.pack.to_lowercase().contains(s))
            })
            .collect()
    }
}

pub fn parse_sample_index(reader: impl Read) -> Result<SampleLibrary, IngestError> {
    let mut csv = csv::ReaderBuilder::new()
        .trim(csv::Trim::All)
        .from_reader(reader);
    let headers: Vec<String> = csv
        .headers()?
        .iter()
        .map(|name| {
            name.chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .map(|c| c.to_ascii_lowercase())
                .collect()
        })
        .collect();
    let column = |names: &[&str]| {
        headers
            .iter()
            .position(|name| names.contains(&name.as_str()))
            .ok_or(IngestError::MissingColumns)
    };
    let file = column(&["file", "filename", "name", "path", "filepath", "samplename"])?;
    let ucs = column(&["ucs", "ucscategory", "ucscatid", "catid", "category"])?;
    let bpm = column(&["bpm", "tempo"])?;
    let pack = column(&["pack", "packname", "samplepack", "sourcepack", "library"])?;
    let mut samples = vec![];
    for (index, record) in csv.records().enumerate() {
        let record = record?;
        let invalid = || IngestError::InvalidSample(index + 2);
        let file = record
            .get(file)
            .filter(|s| !s.is_empty())
            .ok_or_else(invalid)?;
        let bpm = match &record[bpm] {
            "" => None,
            value => Some(
                value
                    .parse::<f32>()
                    .ok()
                    .filter(|n| n.is_finite() && *n > 0.0)
                    .ok_or_else(invalid)?,
            ),
        };
        samples.push(Sample {
            file: file.into(),
            ucs: record[ucs].into(),
            bpm,
            pack: record[pack].into(),
        });
    }
    Ok(SampleLibrary(samples))
}

#[derive(Debug, PartialEq, Serialize)]
pub struct AudioTags {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub sample_rate: Option<u32>,
    pub bit_depth: Option<u8>,
    pub channels: Option<u8>,
    pub duration: f64,
}

#[derive(Debug, PartialEq, Serialize)]
pub enum Extracted {
    Text(String),
    Json(serde_json::Value),
    Audio(AudioTags),
    SampleIndex(SampleLibrary),
}

#[derive(Debug, PartialEq, Serialize)]
pub enum IngestOutcome {
    Extracted(Extracted),
    Unsupported,
    /// Excluded from the index; the original stays where the user left it.
    Quarantined {
        reason: String,
    },
}

pub fn scan_files(root: &Path) -> Result<Vec<PathBuf>, IngestError> {
    let mut files = vec![];
    for entry in WalkBuilder::new(root)
        .follow_links(false)
        .standard_filters(true)
        .require_git(false)
        .build()
    {
        let entry = entry?;
        if entry.file_type().is_some_and(|kind| kind.is_file()) {
            files.push(entry.into_path());
        }
    }
    files.sort();
    Ok(files)
}

pub fn ingest_file(path: &Path) -> IngestOutcome {
    match extract(path) {
        Ok(Some(value)) => IngestOutcome::Extracted(value),
        Ok(None) => IngestOutcome::Unsupported,
        Err(err) => IngestOutcome::Quarantined {
            reason: err.to_string(),
        },
    }
}

fn read_bounded(path: &Path) -> Result<Vec<u8>, IngestError> {
    let mut data = vec![];
    std::fs::File::open(path)?
        .take(TEXT_LIMIT + 1)
        .read_to_end(&mut data)?;
    if data.len() as u64 > TEXT_LIMIT {
        return Err(IngestError::TooLarge);
    }
    Ok(data)
}

fn extract(path: &Path) -> Result<Option<Extracted>, IngestError> {
    if !std::fs::symlink_metadata(path)?.is_file() {
        return Ok(None);
    }
    if path
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case(SAMPLE_INDEX))
    {
        return Ok(Some(Extracted::SampleIndex(parse_sample_index(
            read_bounded(path)?.as_slice(),
        )?)));
    }
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match extension.as_str() {
        "txt" | "md" | "markdown" | "csv" => Ok(Some(Extracted::Text(
            String::from_utf8(read_bounded(path)?)
                .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?,
        ))),
        "json" => Ok(Some(Extracted::Json(serde_json::from_slice(
            &read_bounded(path)?,
        )?))),
        "wav" | "flac" | "mp3" | "ogg" | "opus" | "m4a" | "aac" | "aiff" | "aif" | "ape"
        | "mp4" => {
            let audio = Probe::open(path)?.guess_file_type()?.read()?;
            let tag = audio.primary_tag().or_else(|| audio.first_tag());
            let properties = audio.properties();
            Ok(Some(Extracted::Audio(AudioTags {
                title: tag.and_then(Accessor::title).map(|v| v.into_owned()),
                artist: tag.and_then(Accessor::artist).map(|v| v.into_owned()),
                album: tag.and_then(Accessor::album).map(|v| v.into_owned()),
                sample_rate: properties.sample_rate(),
                bit_depth: properties.bit_depth(),
                channels: properties.channels(),
                duration: properties.duration().as_secs_f64(),
            })))
        }
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_plain_ledger_csv_and_pcm_wav_properties() {
        let dir = tempfile::tempdir().unwrap();
        let ledger = dir.path().join("ledger.csv");
        let csv = "type,amount\nrevenue,1200";
        std::fs::write(&ledger, csv).unwrap();
        assert_eq!(
            ingest_file(&ledger),
            IngestOutcome::Extracted(Extracted::Text(csv.into()))
        );

        let path = dir.path().join("tone.wav");
        let mut wave = b"RIFF".to_vec();
        wave.extend(16_036_u32.to_le_bytes());
        wave.extend(b"WAVEfmt ");
        wave.extend(16_u32.to_le_bytes());
        wave.extend([1, 0, 1, 0]);
        wave.extend(8_000_u32.to_le_bytes());
        wave.extend(16_000_u32.to_le_bytes());
        wave.extend([2, 0, 16, 0]);
        wave.extend(b"data");
        wave.extend(16_000_u32.to_le_bytes());
        wave.resize(16_044, 0);
        std::fs::write(&path, wave).unwrap();
        let IngestOutcome::Extracted(Extracted::Audio(metadata)) = ingest_file(&path) else {
            panic!("WAV not read");
        };
        assert_eq!(
            (metadata.sample_rate, metadata.bit_depth, metadata.channels),
            (Some(8_000), Some(16), Some(1))
        );
        assert_eq!(metadata.duration, 1.0);
    }

    #[test]
    fn sample_index_is_read_directly_and_searches_all_fields() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(SAMPLE_INDEX);
        std::fs::write(&path, "Filename,UCS CatID,BPM,Sample Pack\nfirst.wav,DRUMKick,120,Studio\nsecond.wav,AMBBirds,,Nature\n").unwrap();
        let IngestOutcome::Extracted(Extracted::SampleIndex(library)) = ingest_file(&path) else {
            panic!("sample index not read")
        };
        let found = library.search(Some("drum"), Some(120.0), Some("studio"));
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].file, "first.wav");
        assert!(library.search(Some("Birds"), Some(120.0), None).is_empty());
        assert!(
            parse_sample_index(&b"File,UCS,BPM,Pack\n"[..])
                .unwrap()
                .0
                .is_empty()
        );
        assert!(parse_sample_index(&b"File,UCS,BPM,Pack\na.wav,a,NaN,b\n"[..]).is_err());
    }

    #[test]
    fn scans_ignore_rules_and_quarantines_corrupt_inputs_without_moving_them() {
        let dir = tempfile::tempdir().unwrap();
        let broken = dir.path().join("broken.json");
        let audio = dir.path().join("broken.wav");
        let text = dir.path().join("notes.md");
        std::fs::write(&broken, b"{").unwrap();
        std::fs::write(&audio, b"invalid WAV").unwrap();
        std::fs::write(&text, b"local text").unwrap();
        std::fs::write(dir.path().join(".ignore"), "skip.txt\n").unwrap();
        std::fs::write(dir.path().join("skip.txt"), "").unwrap();
        assert_eq!(
            scan_files(dir.path()).unwrap(),
            [broken.clone(), audio.clone(), text.clone()]
        );
        assert_eq!(
            ingest_file(&text),
            IngestOutcome::Extracted(Extracted::Text("local text".into()))
        );
        assert!(matches!(
            ingest_file(&broken),
            IngestOutcome::Quarantined { .. }
        ));
        assert!(matches!(
            ingest_file(&audio),
            IngestOutcome::Quarantined { .. }
        ));
        assert_eq!(std::fs::read(&broken).unwrap(), b"{");
    }
}
