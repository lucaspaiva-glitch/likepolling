use anyhow::{ensure, Context, Result};

pub const MAX_BYTES: usize = 20_000_000;
pub const MAX_CHUNKS: usize = 3_000;
const CHUNK_TOKENS: usize = 350;
const OVERLAP: usize = 50;

#[derive(Debug)]
pub struct Chunk {
    pub location: String,
    pub text: String,
}

pub fn is_image(kind: &str) -> bool {
    matches!(
        kind,
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "tif" | "tiff" | "svg" | "heic"
    )
}

pub fn format_size(bytes: usize) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    }
}

fn image_dimensions(kind: &str, bytes: &[u8]) -> Option<(u32, u32)> {
    match kind {
        "png" if bytes.len() >= 24 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" => {
            let w = u32::from_be_bytes(bytes[16..20].try_into().ok()?);
            let h = u32::from_be_bytes(bytes[20..24].try_into().ok()?);
            Some((w, h))
        }
        "gif" if bytes.len() >= 10 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") => {
            let w = u16::from_le_bytes(bytes[6..8].try_into().ok()?) as u32;
            let h = u16::from_le_bytes(bytes[8..10].try_into().ok()?) as u32;
            Some((w, h))
        }
        "bmp" if bytes.len() >= 26 && &bytes[0..2] == b"BM" => {
            let w = i32::from_le_bytes(bytes[18..22].try_into().ok()?).unsigned_abs();
            let h = i32::from_le_bytes(bytes[22..26].try_into().ok()?).unsigned_abs();
            Some((w, h))
        }
        "webp" if bytes.len() >= 30 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" => {
            match &bytes[12..16] {
                b"VP8X" if bytes.len() >= 30 => {
                    let w = 1 + u32::from_le_bytes([bytes[24], bytes[25], bytes[26], 0]);
                    let h = 1 + u32::from_le_bytes([bytes[27], bytes[28], bytes[29], 0]);
                    Some((w, h))
                }
                b"VP8 " if bytes.len() >= 30 => {
                    let w = u16::from_le_bytes(bytes[26..28].try_into().ok()?) as u32 & 0x3fff;
                    let h = u16::from_le_bytes(bytes[28..30].try_into().ok()?) as u32 & 0x3fff;
                    Some((w, h))
                }
                b"VP8L" if bytes.len() >= 25 => {
                    let bits = u32::from_le_bytes(bytes[21..25].try_into().ok()?);
                    let w = (bits & 0x3fff) + 1;
                    let h = ((bits >> 14) & 0x3fff) + 1;
                    Some((w, h))
                }
                _ => None,
            }
        }
        "jpg" | "jpeg" if bytes.len() >= 4 && bytes[0] == 0xff && bytes[1] == 0xd8 => {
            let mut i = 2;
            while i + 8 < bytes.len() {
                if bytes[i] != 0xff {
                    i += 1;
                    continue;
                }
                while i < bytes.len() && bytes[i] == 0xff {
                    i += 1;
                }
                if i >= bytes.len() {
                    break;
                }
                let marker = bytes[i];
                i += 1;
                if matches!(marker, 0xd8 | 0xd9 | 0x01 | 0xd0..=0xd7) {
                    continue;
                }
                if i + 2 > bytes.len() {
                    break;
                }
                let seg_len = u16::from_be_bytes([bytes[i], bytes[i + 1]]) as usize;
                if seg_len < 2 || i + seg_len > bytes.len() {
                    break;
                }
                if matches!(marker, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf)
                    && seg_len >= 7
                {
                    let h = u16::from_be_bytes([bytes[i + 3], bytes[i + 4]]) as u32;
                    let w = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
                    return Some((w, h));
                }
                i += seg_len;
            }
            None
        }
        _ => None,
    }
}

pub fn is_screenshot(kind: &str, title: &str) -> bool {
    if !is_image(kind) {
        return false;
    }
    let stem = title.rsplit_once('.').map_or(title, |(stem, _)| stem);
    let name = stem.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase();
    ["screenshot", "screencapture", "screenclip", "snippingtool", "printscreen"]
        .iter().any(|prefix| name.starts_with(prefix))
        || (!name.is_empty() && name.chars().all(char::is_numeric))
}

pub fn parse_image(kind: &str, bytes: &[u8]) -> Result<Vec<Chunk>> {
    let text = if kind == "svg" {
        html2text::from_read(bytes, 120).ok()
    } else {
        native_image_ocr(kind, bytes)
    };
    let format = kind.to_ascii_uppercase();
    let size = image_dimensions(kind, bytes).map_or(format.clone(), |(w, h)| format!("{w}x{h} {format}"));
    let file_size = format_size(bytes.len());
    if let Some(text) = text.as_deref().filter(|text| text.chars().any(char::is_alphanumeric)) {
        let details = format!("Image ({size}, {file_size})");
        return chunk([("Image text", text), ("Image details", details.as_str())]);
    }
    let status = if text.is_some() { "no readable text detected" } else { "text recognition unavailable" };
    chunk([("Image details", format!("Image ({size}, {file_size}) — {status}").as_str())])
}

#[cfg(test)]
#[test]
fn image_text_fallback_does_not_emit_filename_keywords() {
    let chunks = parse_image("svg", b"<svg xmlns='http://www.w3.org/2000/svg'/>").unwrap();
    assert_eq!(chunks[0].text, "Image (SVG, 42 B) — no readable text detected");
}

#[cfg(all(test, windows))]
#[test]
fn windows_ocr_reads_text_and_reports_a_blank_image() {
    let Some(directory) = std::env::var_os("POCKET_BOT_OCR_FIXTURES") else { return };
    let directory = std::path::Path::new(&directory);
    let text = std::fs::read(directory.join("Screenshot 2026-12-05 194458.png")).unwrap();
    let blank = std::fs::read(directory.join("Screenshot Blank.png")).unwrap();
    assert!(parse_image("png", &text).unwrap()[0].text.contains("Travel budget: 42000 dollars"));
    assert!(parse_image("png", &blank).unwrap()[0].text.starts_with("Image (1000x280 PNG, "));
    assert!(parse_image("png", &blank).unwrap()[0].text.ends_with(") — no readable text detected"));
}

#[cfg(not(windows))]
fn native_image_ocr(_kind: &str, _bytes: &[u8]) -> Option<String> {
    None
}

#[cfg(windows)]
fn native_image_ocr(kind: &str, bytes: &[u8]) -> Option<String> {
    use std::{io::Read, os::windows::process::CommandExt, path::Path, process::{Command, Stdio}, thread, time::{Duration, Instant}};

    let work = tempfile::tempdir().ok()?;
    let input = work.path().join(format!("image.{kind}"));
    std::fs::write(&input, bytes).ok()?;
    let system_root = std::env::var_os("SystemRoot")?;
    let powershell = Path::new(&system_root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let mut child = Command::new(powershell)
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", include_str!("image_ocr.ps1")])
        .env("POCKET_BOT_OCR_IMAGE", input)
        .creation_flags(0x0800_0000)
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let mut stdout = child.stdout.take()?;
    let output = thread::spawn(move || {
        let mut text = String::new();
        stdout.read_to_string(&mut text).ok().map(|_| text)
    });
    let until = Instant::now() + Duration::from_secs(8);
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success().then(|| output.join().ok().flatten()).flatten(),
            Ok(None) if Instant::now() < until => thread::sleep(Duration::from_millis(30)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

pub fn parse_pdf_or_metadata(title: &str, bytes: &[u8]) -> Result<(Vec<Chunk>, Option<String>)> {
    if let Ok(chunks) = parse("pdf", bytes) {
        return Ok((chunks, None));
    }
    let document = lopdf::Document::load_mem(bytes).ok();
    let pages = document.as_ref().map(|pdf| pdf.get_pages().len()).filter(|n| *n > 0);
    let details = document.as_ref().and_then(|pdf| {
        let info = pdf.trailer.get(b"Info").ok()?.as_reference().ok()?;
        let info = pdf.get_dictionary(info).ok()?;
        Some([("Title", b"Title".as_slice()), ("Subject", b"Subject"), ("Author", b"Author")]
            .into_iter().filter_map(|(label, key)| {
                let value = lopdf::decode_text_string(info.get(key).ok()?).ok()?;
                (!value.trim().is_empty()).then(|| format!("{label}: {value}"))
            }).collect::<Vec<_>>().join("\n"))
    }).unwrap_or_default();
    let summary = format!(
        "PDF document: {title}\nPages: {}\nFile size: {}\n{details}\nNote: No selectable text could be read; PDF details are indexed.",
        pages.map(|n| n.to_string()).unwrap_or_else(|| "Unknown".into()), format_size(bytes.len())
    );
    let chunks = chunk([("PDF metadata", summary.as_str())])?;
    Ok((
        chunks,
        Some("I saved that PDF’s file details, though it had no selectable text.".into()),
    ))
}

pub fn classify(kind: &str, title: &str, text: &str) -> (String, String, Vec<String>) {
    let (category, folder) = match kind {
        "pdf" => ("PDFs", "Documents/PDFs"),
        "docx" | "odt" | "rtf" | "epub" => ("Documents", "Documents/Word & Docs"),
        "pptx" => ("Presentations", "Presentations"),
        "xls" | "xlsx" | "xlsb" | "ods" | "csv" | "tsv" => ("Spreadsheets", "Spreadsheets & Data"),
        k if is_screenshot(k, title) => ("Images", "Images/Screenshots"),
        k if is_image(k) => ("Images", "Images"),
        k if crate::music::is_session(k) => ("Audio", "Audio/DAW Sessions"),
        k if crate::music::is_loop(k) => ("Audio", "Audio/Loops & REX"),
        "wav" | "aif" | "aiff" => ("Audio", "Audio/WAV & Stems"),
        k if crate::music::is_audio(k) => ("Audio", "Audio/Exports"),
        "json" | "jsonl" | "xml" | "yaml" | "yml" | "toml" | "sql" => ("Data & Code", "Data & Code"),
        "rs" | "py" | "js" | "jsx" | "ts" | "tsx" | "css" | "sh" | "c" | "h" | "cpp" | "hpp"
        | "cs" | "java" | "kt" | "go" | "rb" | "php" | "swift" | "lua" | "r" | "ipynb" => {
            ("Data & Code", "Data & Code")
        }
        _ => ("Notes & Text", "Notes & Text"),
    };
    let mut tags = Vec::new();
    if !kind.is_empty() {
        tags.push(kind.to_ascii_lowercase());
    }
    let stem = title.rsplit_once('.').map(|(s, _)| s).unwrap_or(title);
    for word in stem
        .split(|c: char| !c.is_alphanumeric())
        .chain(text.split(|c: char| !c.is_alphanumeric()).take(40))
    {
        let w = word.to_ascii_lowercase();
        if w.len() >= 4
            && !matches!(
                w.as_str(),
                "this" | "that" | "with" | "from" | "have" | "were" | "been" | "will" | "your"
                    | "about" | "into" | "more" | "some" | "they" | "them" | "their" | "what"
                    | "when" | "where" | "which" | "file" | "document" | "page" | "size" | "format"
                    | "metadata" | "keywords" | "image" | "text" | "notes" | "sample"
            )
            && !tags.contains(&w)
        {
            tags.push(w);
            if tags.len() >= 5 {
                break;
            }
        }
    }
    (category.to_owned(), folder.to_owned(), tags)
}

pub fn supported(kind: &str) -> bool {
    crate::document::supported(kind)
        || matches!(
            kind,
            "pdf"
                | "txt"
                | "md"
                | "markdown"
                | "json"
                | "jsonl"
                | "xml"
                | "yaml"
                | "yml"
                | "toml"
                | "log"
                | "ini"
                | "srt"
                | "vtt"
                | "rs"
                | "py"
                | "js"
                | "jsx"
                | "ts"
                | "tsx"
                | "css"
                | "sql"
                | "sh"
                | "c"
                | "h"
                | "cpp"
                | "hpp"
                | "cs"
                | "java"
                | "kt"
                | "go"
                | "rb"
                | "php"
                | "swift"
                | "lua"
                | "r"
                | "ipynb"
        )
}

pub fn document_sections(kind: &str, bytes: &[u8]) -> Result<Vec<(String, String)>> {
    if kind == "pdf" {
        let primary = std::panic::catch_unwind(|| pdf_extract::extract_text_from_mem_by_pages(bytes))
            .ok().and_then(Result::ok).unwrap_or_default();
        let pages = if primary.is_empty() || primary.iter().any(|page| !has_pdf_text(page)) {
            let fallback = lopdf::Document::load_mem(bytes).ok();
            let count = fallback.as_ref().map(|pdf| pdf.get_pages().len()).unwrap_or(0).max(primary.len());
            (0..count).map(|i| {
                primary.get(i).filter(|page| has_pdf_text(page)).cloned().unwrap_or_else(|| {
                    fallback.as_ref().and_then(|pdf| pdf.extract_text(&[(i + 1) as u32]).ok()).unwrap_or_default()
                })
            }).collect()
        } else {
            primary
        };
        ensure!(
            pages.iter().any(|page| has_pdf_text(page)),
            "I can't read pictures yet. Paste the text or give me a PDF with selectable text."
        );
        return Ok(pages
            .into_iter()
            .enumerate()
            .filter(|(_, page)| has_pdf_text(page))
            .map(|(i, page)| (format!("Page {}", i + 1), page))
            .collect());
    }
    if crate::document::supported(kind) {
        return crate::document::extract(kind, bytes);
    }
    let text = std::str::from_utf8(bytes)
        .context("Save that file as UTF-8 text or paste its text and try again.")?;
    Ok(vec![(
        "Document".into(),
        text.trim_start_matches('\u{feff}').into(),
    )])
}

fn has_pdf_text(page: &str) -> bool {
    page.chars().any(char::is_alphanumeric)
}

pub fn parse(kind: &str, bytes: &[u8]) -> Result<Vec<Chunk>> {
    if kind == "pdf" || crate::document::supported(kind) {
        let sections = document_sections(kind, bytes)?;
        if matches!(kind, "csv" | "tsv" | "xls" | "xlsx" | "xlsb" | "ods") {
            let chunks = chunk(sections.iter().map(|(location, text)| (location.as_str(), text.as_str())))?;
            ensure!(!chunks.is_empty(), "I found no data in that spreadsheet.");
            return Ok(chunks);
        }
        let mut chunks = Vec::new();
        for (location, page) in &sections {
            chunks.extend(chunk([(location.as_str(), page.as_str())])?);
            ensure!(
                chunks.len() <= MAX_CHUNKS,
                "That document has too much text. Try a smaller section at a time."
            );
        }
        ensure!(
            !chunks.is_empty(),
            "I found no text in that file. Try pasting its text instead."
        );
        return Ok(chunks);
    }
    let text = std::str::from_utf8(bytes)
        .context("Save the text or transcript as UTF-8 and try again.")?;
    let text = text.trim_start_matches('\u{feff}');
    let chunks = if matches!(kind, "srt" | "vtt") {
        let clean = text.replace("\r\n", "\n");
        let cues = clean
            .split("\n\n")
            .filter_map(|block| {
                let mut lines = block.lines();
                let timing = lines.find_map(|line| {
                    let (start, end) = line.split_once("-->")?;
                    let start = start.trim();
                    let end = end.split_whitespace().next()?;
                    let looks_like_time = |time: &str| {
                        time.contains(':')
                            && time
                                .chars()
                                .all(|c| c.is_ascii_digit() || matches!(c, ':' | ',' | '.'))
                    };
                    (looks_like_time(start) && looks_like_time(end)).then_some((start, end))
                })?;
                Some((
                    format!("{} → {}", timing.0, timing.1),
                    lines.collect::<Vec<_>>().join(" "),
                ))
            })
            .collect::<Vec<_>>();
        chunk(cues.iter().map(|(loc, line)| (loc.as_str(), line.as_str())))?
    } else {
        let lines = text
            .lines()
            .enumerate()
            .map(|(i, line)| (format!("Line {}", i + 1), line))
            .collect::<Vec<_>>();
        chunk(lines.iter().map(|(loc, line)| (loc.as_str(), *line)))?
    };
    ensure!(
        !chunks.is_empty(),
        "No readable text found. Paste some notes or use a TXT, SRT or VTT transcript with text."
    );
    Ok(chunks)
}

pub(crate) fn chunk<'a>(
    segments: impl IntoIterator<Item = (&'a str, &'a str)>,
) -> Result<Vec<Chunk>> {
    let mut words = Vec::new();
    let mut chunks = Vec::new();
    let mut tokens = 0;
    let mut fresh = false;
    for (location, text) in segments {
        for word in text.split_whitespace() {
            for part in split_word(word) {
                let cost = part.len().div_ceil(4).max(1);
                if tokens + cost > CHUNK_TOKENS && fresh {
                    chunks.push(render(&words));
                    ensure!(
                        chunks.len() < MAX_CHUNKS,
                        "That's too much text at once. Try a smaller file or fewer notes."
                    );
                    let mut overlap = 0;
                    let keep = words
                        .iter()
                        .rev()
                        .take_while(|(_, _, cost)| {
                            overlap += cost;
                            overlap <= OVERLAP
                        })
                        .count();
                    words.drain(..words.len() - keep);
                    tokens = words.iter().map(|(_, _, cost)| cost).sum();
                }
                words.push((location, part, cost));
                tokens += cost;
                fresh = true;
            }
        }
    }
    if fresh {
        chunks.push(render(&words));
    }
    Ok(chunks)
}

fn split_word(mut word: &str) -> impl Iterator<Item = &str> {
    std::iter::from_fn(move || {
        if word.is_empty() {
            return None;
        }
        let (part, rest) = word.split_at(word.floor_char_boundary(word.len().min(160)));
        word = rest;
        Some(part)
    })
}

fn render(words: &[(&str, &str, usize)]) -> Chunk {
    let first = words[0].0;
    let last = words.last().unwrap().0;
    let mut text = String::new();
    let mut previous = None;
    for &(location, word, _) in words {
        if let Some(previous) = previous {
            text.push(if previous == location { ' ' } else { '\n' });
        }
        text.push_str(word);
        previous = Some(location);
    }
    Chunk {
        location: if first == last {
            first.to_owned()
        } else {
            format!("{first} – {last}")
        },
        text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_audio_and_daw_into_distinct_buckets() {
        for (kind, bucket) in [
            ("wav", "WAV & Stems"), ("aiff", "WAV & Stems"),
            ("reason", "DAW Sessions"), ("als", "DAW Sessions"),
            ("flp", "DAW Sessions"), ("ptx", "DAW Sessions"), ("rpp", "DAW Sessions"),
            ("rx2", "Loops & REX"), ("rex", "Loops & REX"),
            ("mp3", "Exports"), ("m4a", "Exports"),
        ] {
            let (category, folder, _) = classify(kind, &format!("fixture.{kind}"), "");
            assert_eq!(category, "Audio");
            assert_eq!(folder, format!("Audio/{bucket}"));
        }
    }

    #[test]
    fn chunks_overlap_and_retains_locations() {
        let text = (0..400)
            .map(|i| format!("{i:03}"))
            .collect::<Vec<_>>()
            .join("\n");
        let chunks = parse("txt", text.as_bytes()).unwrap();
        assert_eq!(chunks.len(), 2);
        assert_eq!(chunks[0].location, "Line 1 – Line 350");
        assert_eq!(chunks[1].location, "Line 301 – Line 400");
        assert!(chunks[0].text.ends_with("349"));
        assert!(chunks[1].text.starts_with("300"));
        assert!(parse("txt", b" \n ").is_err());
    }

    #[test]
    fn transcript_keeps_timing_not_cue_numbers() {
        let chunks = parse(
            "vtt",
            b"WEBVTT\n\n1\n00:01.000 --> 00:02.000 align:start\nHello world\n",
        )
        .unwrap();
        assert_eq!(chunks[0].location, "00:01.000 → 00:02.000");
        assert_eq!(chunks[0].text, "Hello world");
    }

    #[test]
    fn transcripts_accept_tabs_and_extra_spaces_around_timing_arrows() {
        let vtt = b"WEBVTT\n\n00:01.000\t-->\t 00:02.000 align:start\nTabbed cue\n";
        let srt = b"1\r\n00:00:01,000   -->   00:00:02,000\r\nSpaced cue\r\n";
        for (kind, bytes, expected) in [
            ("vtt", vtt.as_slice(), "Tabbed cue"),
            ("srt", srt.as_slice(), "Spaced cue"),
        ] {
            let chunks = parse(kind, bytes).unwrap();
            assert_eq!(chunks[0].text, expected);
            assert!(chunks[0].location.contains(" → "));
        }
    }
}
