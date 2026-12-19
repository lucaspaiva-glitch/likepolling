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

pub fn supported(kind: &str) -> bool {
    crate::document::supported(kind)
        || matches!(
            kind,
            "pdf"
                | "txt"
                | "md"
                | "markdown"
                | "csv"
                | "tsv"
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
        let pages = pdf_extract::extract_text_from_mem_by_pages(bytes)
            .context("I couldn't read that PDF. Try an unlocked PDF with selectable text.")?;
        ensure!(
            pages.iter().any(|page| !page.trim().is_empty()),
            "I can't read pictures yet. Paste the text or give me a PDF with selectable text."
        );
        return Ok(pages
            .into_iter()
            .enumerate()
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

pub fn parse(kind: &str, bytes: &[u8]) -> Result<Vec<Chunk>> {
    if kind == "pdf" || crate::document::supported(kind) {
        let sections = document_sections(kind, bytes)?;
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
    Chunk {
        location: if first == last {
            first.to_owned()
        } else {
            format!("{first} – {last}")
        },
        text: words
            .iter()
            .map(|(_, word, _)| *word)
            .collect::<Vec<_>>()
            .join(" "),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
