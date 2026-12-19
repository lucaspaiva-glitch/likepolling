use anyhow::{ensure, Context, Result};
use flate2::read::GzDecoder;
use lofty::{
    config::ParseOptions,
    file::{AudioFile, TaggedFileExt},
    probe::Probe,
    tag::ItemKey,
};
use quick_xml::{events::Event, Reader};
use std::{
    fs,
    io::{Cursor, Read},
    path::Path,
};

const MAX_XML: u64 = 40_000_000;
const MAX_PLIST: u64 = 1_000_000;
const MAX_PLISTS: usize = 16;

pub fn is_audio(kind: &str) -> bool {
    matches!(
        kind,
        "wav" | "mp3" | "flac" | "ogg" | "opus" | "m4a" | "aac" | "aiff" | "aif"
    )
}

pub fn is_session(kind: &str) -> bool {
    matches!(kind, "reason" | "als" | "flp" | "ptx" | "rpp" | "logicx" | "logic-metadata")
}

pub fn is_loop(kind: &str) -> bool {
    matches!(kind, "rx2" | "rex")
}

pub fn tags(bytes: &[u8]) -> String {
    let mut options = ParseOptions::new();
    options.read_properties(true);
    options.read_cover_art(false);
    let Some(file) = Probe::new(Cursor::new(bytes))
        .guess_file_type()
        .ok()
        .and_then(|probe| probe.options(options).read().ok())
    else {
        return String::new();
    };
    let mut lines: Vec<String> = [
        ("Title", &[ItemKey::TrackTitle][..]),
        ("Artist", &[ItemKey::TrackArtist, ItemKey::AlbumArtist]),
        ("Album", &[ItemKey::AlbumTitle]),
        ("Year", &[ItemKey::Year, ItemKey::RecordingDate]),
        ("Genre", &[ItemKey::Genre]),
        ("Lyrics", &[ItemKey::Lyrics, ItemKey::UnsyncLyrics]),
        ("BPM", &[ItemKey::Bpm, ItemKey::IntegerBpm]),
    ]
    .iter()
    .filter_map(|(label, keys)| {
        let value = keys.iter().find_map(|key| {
            file.tags()
                .iter()
                .find_map(|tag| tag.get_string(*key).filter(|s| !s.trim().is_empty()))
        })?;
        Some(format!("{label}: {}", value.trim()))
    })
    .collect();
    let props = file.properties();
    let duration = props.duration().as_secs_f64();
    if duration > 0.0 {
        lines.push(format!("Duration: {duration:.2} seconds"));
    }
    if let Some(rate) = props.sample_rate() {
        lines.push(format!("Sample rate: {rate} Hz"));
    }
    if let Some(depth) = props.bit_depth() {
        lines.push(format!("Bit depth: {depth}-bit"));
    }
    if let Some(bitrate) = props.audio_bitrate() {
        lines.push(format!("Bitrate: {bitrate} kbps"));
    }
    if let Some(channels) = props.channels() {
        let ch = match channels {
            1 => "1 (mono)".to_owned(),
            2 => "2 (stereo)".to_owned(),
            n => format!("{n} channels"),
        };
        lines.push(format!("Channels: {ch}"));
    }
    lines.join("\n")
}

#[cfg(test)]
mod metadata_tests {
    use super::*;

    #[test]
    fn reads_pcm_properties_and_id3_tempo_from_wav() {
        let mut body = b"WAVEfmt \x10\0\0\0\x01\0\x02\0".to_vec();
        body.extend(48_000u32.to_le_bytes());
        body.extend(288_000u32.to_le_bytes());
        body.extend([6, 0, 24, 0]);
        body.extend(b"id3 \x18\0\0\0ID3\x03\0\0\0\0\0\x0eTBPM\0\0\0\x04\0\0\x00128");
        body.extend(b"data");
        body.extend(144_000u32.to_le_bytes());
        body.resize(body.len() + 144_000, 0);
        let mut wav = b"RIFF".to_vec();
        wav.extend((body.len() as u32).to_le_bytes());
        wav.extend(body);
        let metadata = tags(&wav);
        for expected in ["Sample rate: 48000 Hz", "Bit depth: 24-bit", "Channels: 2 (stereo)", "Duration: 0.50 seconds", "BPM: 128"] {
            assert!(metadata.contains(expected), "missing {expected} in {metadata}");
        }
    }
}

pub fn ableton(bytes: &[u8]) -> Result<String> {
    let mut xml = Vec::new();
    GzDecoder::new(bytes)
        .take(MAX_XML + 1)
        .read_to_end(&mut xml)
        .context("I couldn't open that Ableton project.")?;
    ensure!(
        xml.len() as u64 <= MAX_XML,
        "That Ableton project is too large to read."
    );
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut stack: Vec<String> = Vec::new();
    let mut lines = Vec::new();
    let mut valid = false;
    loop {
        let event = reader
            .read_event()
            .context("I couldn't read that Ableton project.")?;
        match event {
            Event::Start(ref tag) | Event::Empty(ref tag) => {
                let name = tag.name().as_ref().to_owned();
                let parent = stack.last().map(String::as_str).unwrap_or("");
                let track = matches!(
                    name.as_str(),
                    "AudioTrack"
                        | "MidiTrack"
                        | "ReturnTrack"
                        | "GroupTrack"
                        | "MasterTrack"
                        | "MainTrack"
                );
                if name == "Ableton" {
                    valid = true;
                }
                if track {
                    lines.push(format!("Track type: {name}"));
                } else if parent == "Devices" && name != "Devices" {
                    lines.push(format!("Device: {name}"));
                }
                let label = match (parent, name.as_str()) {
                    ("Tempo", "Manual") => Some("Tempo"),
                    ("Name", "EffectiveName")
                        if stack.iter().rev().any(|s| s.ends_with("Track")) =>
                    {
                        Some("Track name")
                    }
                    ("AudioClip" | "MidiClip", "Name") => Some("Clip name"),
                    ("FileRef", "Path" | "RelativePath" | "Name") => Some("Sample"),
                    (_, "Numerator") if stack.iter().any(|s| s.contains("TimeSignature")) => {
                        Some("Time signature numerator")
                    }
                    (_, "Denominator") if stack.iter().any(|s| s.contains("TimeSignature")) => {
                        Some("Time signature denominator")
                    }
                    (_, "RootNote") => Some("Key root"),
                    (_, "ScaleName") => Some("Scale"),
                    (_, "PlugName" | "PluginName") => Some("Plug-in"),
                    _ => None,
                };
                if let Some(label) = label {
                    if let Some(value) = tag.try_get_attribute("Value")? {
                        let value = quick_xml::escape::unescape(&value.value)?;
                        let value = if label == "Sample" {
                            value.rsplit(['/', '\\']).next().unwrap_or(&value)
                        } else {
                            &value
                        };
                        if !value.is_empty() {
                            lines.push(format!("{label}: {value}"));
                        }
                    }
                }
                if matches!(event, Event::Start(_)) {
                    ensure!(
                        stack.len() < 128,
                        "That Ableton project is too deeply nested."
                    );
                    stack.push(name);
                }
                ensure!(
                    lines.len() <= 10_000,
                    "That Ableton project has too many details to read at once."
                );
            }
            Event::End(_) => {
                stack.pop();
            }
            Event::Eof => break,
            _ => {}
        }
    }
    ensure!(valid, "That isn't an Ableton Live Set I can read.");
    Ok(lines.join("\n"))
}

fn plist_details(bytes: &[u8]) -> Result<Vec<String>> {
    let value = plist::Value::from_reader(Cursor::new(bytes))?;
    let mut lines = Vec::new();
    if let Some(map) = value.as_dictionary() {
        for (key, value) in map {
            let name: String = key
                .to_ascii_lowercase()
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .collect();
            let label = match name.as_str() {
                "tempo" | "bpm" | "projecttempo" => "Tempo",
                "key" | "songkey" | "projectkey" | "keysignature" => "Key",
                "samplerate" | "projectsamplerate" => "Sample rate",
                "trackcount" | "numberoftracks" => "Track count",
                "songname" | "projectname" | "title" | "name" => "Song name",
                _ => continue,
            };
            let shown = match value {
                plist::Value::String(s) => s.to_owned(),
                plist::Value::Integer(i) => i.to_string(),
                plist::Value::Real(n) => n.to_string(),
                _ => continue,
            };
            lines.push(format!("{label}: {shown}"));
        }
    }
    Ok(lines)
}

fn is_logic_plist(name: &str) -> bool {
    name.ends_with("/Resources/ProjectInformation.plist")
        || name
            .rsplit_once("/MetaData.plist")
            .is_some_and(|(parent, rest)| {
                rest.is_empty()
                    && parent
                        .rsplit_once('/')
                        .is_some_and(|(container, _)| container.ends_with("/Alternatives"))
            })
}

pub fn logic_zip(bytes: &[u8]) -> Result<String> {
    let mut archive = crate::document::checked_archive(bytes)?;
    let mut names = archive
        .file_names()
        .filter_map(Result::ok)
        .filter(|name| name.contains(".logicx/") && is_logic_plist(name))
        .map(|name| name.into_owned())
        .collect::<Vec<_>>();
    names.sort_unstable();
    let mut lines = Vec::new();
    for name in names.into_iter().take(MAX_PLISTS) {
        let mut bytes = Vec::new();
        archive
            .by_name(&name)?
            .take(MAX_PLIST + 1)
            .read_to_end(&mut bytes)?;
        ensure!(
            bytes.len() as u64 <= MAX_PLIST,
            "That Logic metadata file is too large."
        );
        if let Ok(details) = plist_details(&bytes) {
            lines.extend(details);
        }
    }
    ensure!(
        !lines.is_empty(),
        "I couldn't find readable Logic project details in that ZIP."
    );
    Ok(lines.join("\n"))
}

pub fn logic_folder(path: &Path) -> Result<String> {
    let mut files = Vec::new();
    let local_dir = |path: &Path| fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_dir());
    if local_dir(&path.join("Resources")) {
        files.push(path.join("Resources/ProjectInformation.plist"));
    }
    let alternatives = path.join("Alternatives");
    if local_dir(&alternatives) {
        if let Ok(entries) = fs::read_dir(alternatives) {
            for entry in entries.take(MAX_PLISTS - 1).flatten() {
                if entry.file_type().is_ok_and(|t| t.is_dir()) {
                    files.push(entry.path().join("MetaData.plist"));
                }
            }
        }
    }
    files.sort_unstable();
    let mut lines = Vec::new();
    for file in files {
        if fs::symlink_metadata(&file)
            .is_ok_and(|m| m.file_type().is_file() && m.len() <= MAX_PLIST)
        {
            let mut bytes = Vec::new();
            fs::File::open(&file)?
                .take(MAX_PLIST + 1)
                .read_to_end(&mut bytes)?;
            if bytes.len() as u64 <= MAX_PLIST {
                if let Ok(details) = plist_details(&bytes) {
                    lines.extend(details);
                }
            }
        }
    }
    Ok(lines.join("\n"))
}

pub fn reason(bytes: &[u8]) -> String {
    fn readable(text: &str) -> bool {
        (4..=80).contains(&text.chars().count())
            && text.chars().any(char::is_alphabetic)
            && text
                .chars()
                .all(|c| c.is_alphanumeric() || " _-./&()+!".contains(c))
    }
    let mut lines = Vec::new();
    let mut push = |s: &str| {
        let s = s.trim();
        if lines.len() < 80 && readable(s) && !lines.iter().any(|old| old == s) {
            lines.push(s.to_owned());
        }
    };
    for data in bytes.split(|b| *b < b' ' || *b == 127) {
        if data.len() <= 320 {
            if let Ok(value) = std::str::from_utf8(data) {
                push(value);
            }
        }
    }
    for offset in 0..bytes.len().min(2) {
        for big_endian in [false, true] {
            let mut run = Vec::new();
            for pair in bytes[offset..].chunks_exact(2) {
                let pair = [pair[0], pair[1]];
                let value = if big_endian {
                    u16::from_be_bytes(pair)
                } else {
                    u16::from_le_bytes(pair)
                };
                if (32..127).contains(&value) {
                    if run.len() <= 80 {
                        run.push(value);
                    }
                } else if !run.is_empty() {
                    if let Ok(value) = String::from_utf16(&run) {
                        push(&value);
                    }
                    run.clear();
                }
            }
            if let Ok(value) = String::from_utf16(&run) {
                push(&value);
            }
        }
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn reads_track_metadata_from_a_wave_recording() {
        let mut chunks =
            b"WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x80\x3e\0\0\x02\0\x10\0data\x02\0\0\0\0\0"
                .to_vec();
        chunks.extend(b"LIST\x14\0\0\0INFOINAM\x08\0\0\0My Song\0");
        let mut wav = b"RIFF".to_vec();
        wav.extend((chunks.len() as u32).to_le_bytes());
        wav.extend(chunks);
        let info = tags(&wav);
        assert!(info.contains("Title: My Song"), "{info}");
        assert!(info.contains("Sample rate: 8000 Hz"), "{info}");
    }

    #[test]
    fn imports_gzipped_ableton_project_details_without_sample_paths() {
        let mut compressed =
            flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        compressed.write_all(br#"<Ableton><LiveSet><Tempo><Manual Value="98"/></Tempo><Tracks><AudioTrack><Name><EffectiveName Value="Piano &amp; Voices"/></Name><Devices><Compressor2/></Devices><AudioClip><Name Value="Verse"/><FileRef><Path Value="/private/test.wav"/></FileRef></AudioClip></AudioTrack></Tracks></LiveSet></Ableton>"#).unwrap();
        let text = ableton(&compressed.finish().unwrap()).unwrap();
        for expected in [
            "Tempo: 98",
            "Track type: AudioTrack",
            "Piano & Voices",
            "Device: Compressor2",
            "Verse",
            "Sample: test.wav",
        ] {
            assert!(text.contains(expected), "{text}");
        }
        assert!(!text.contains("/private/"));
    }

    #[test]
    fn reason_reads_candidates_and_logic_limits_metadata_to_known_fields() {
        let mut bytes = b"\0Mixer Track\0".to_vec();
        bytes.extend(
            "Subtractor"
                .encode_utf16()
                .chain([0])
                .flat_map(u16::to_le_bytes),
        );
        assert!(reason(&bytes).contains("Subtractor"));
        assert!(reason(&bytes).contains("Mixer Track"));
        let details = plist_details(b"<plist version=\"1.0\"><dict><key>Tempo</key><integer>120</integer><key>Other</key><string>hidden</string></dict></plist>").unwrap();
        assert_eq!(details, ["Tempo: 120"]);
    }
}
