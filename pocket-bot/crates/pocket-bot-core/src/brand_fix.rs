use std::{
    collections::{BTreeMap, BTreeSet},
    io::{Cursor, Read, Write},
    ops::Range,
    path::{Path, PathBuf},
};

use quick_xml::{Reader, events::Event};
use regex::{Regex, RegexBuilder};
use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};

pub use crate::export::{ExportError, Output};
use crate::{
    brand_book::BrandFact,
    export::{self, facts, xml},
};

pub fn supports(path: &Path) -> bool {
    matches!(
        export::extension(path).as_str(),
        "txt" | "md" | "markdown" | "csv" | "json" | "eml" | "docx" | "pptx"
    )
}

pub(crate) struct ClaimFilter(Option<Regex>);

impl ClaimFilter {
    pub(crate) fn new(memory: &[BrandFact]) -> Result<Self, ExportError> {
        let mut phrases: Vec<_> = facts(memory, "banned").collect();
        phrases.sort_by_key(|word| std::cmp::Reverse(word.len()));
        let patterns = phrases
            .iter()
            .map(|word| {
                let phrase = word
                    .split_whitespace()
                    .map(regex::escape)
                    .collect::<Vec<_>>()
                    .join(r"\s+");
                let left = if word.starts_with(char::is_alphanumeric) {
                    r"\b"
                } else {
                    ""
                };
                let right = if word.ends_with(char::is_alphanumeric) {
                    r"\b"
                } else {
                    ""
                };
                format!("{left}{phrase}{right}")
            })
            .collect::<Vec<_>>();
        Ok(Self(if patterns.is_empty() {
            None
        } else {
            Some(
                RegexBuilder::new(&patterns.join("|"))
                    .case_insensitive(true)
                    .build()
                    .map_err(|_| ExportError::Invalid)?,
            )
        }))
    }

    pub(crate) fn cleaned(&self, text: &str) -> String {
        self.0.as_ref().map_or_else(
            || text.to_owned(),
            |rules| rules.replace_all(text, "").into_owned(),
        )
    }
}

struct Review<'a> {
    filter: &'a ClaimFilter,
    removed: BTreeMap<String, usize>,
    observed: String,
}

fn horizontal_space(c: char) -> bool {
    c != '\n' && c != '\r' && c.is_whitespace()
}

fn orphaned_prefix(text: &str) -> usize {
    let tail = text.trim_start_matches(horizontal_space);
    let remaining = tail.trim_start_matches(['.', '!', '?', ',', ';', ':']);
    if tail.len() != remaining.len() && remaining.chars().next().is_none_or(char::is_whitespace) {
        text.len() - remaining.trim_start_matches(horizontal_space).len()
    } else {
        0
    }
}

impl<'a> Review<'a> {
    fn new(filter: &'a ClaimFilter) -> Self {
        Self {
            filter,
            removed: BTreeMap::new(),
            observed: String::new(),
        }
    }

    fn ranges(&mut self, text: &str) -> Vec<Range<usize>> {
        self.observed.push_str(text);
        self.observed.push('\n');
        let mut ranges = Vec::new();
        let mut cursor = 0;
        let mut leading = true;
        let mut matches = self
            .filter
            .0
            .iter()
            .flat_map(|rules| rules.find_iter(text))
            .peekable();
        while let Some(m) = matches.next() {
            *self.removed.entry(m.as_str().into()).or_default() += 1;
            let mut range = m.range();
            let gap = &text[cursor..range.start];
            leading = if let Some((_, line)) = gap.rsplit_once(['\r', '\n']) {
                line.chars().all(horizontal_space)
            } else {
                leading && gap.chars().all(horizontal_space)
            };
            if leading {
                let end = range.end + orphaned_prefix(&text[range.end..]);
                if matches.peek().is_none_or(|next| next.start() >= end) {
                    range.end = end;
                }
            }
            cursor = range.end;
            ranges.push(range);
        }
        ranges
    }

    fn clean(&mut self, text: &str) -> String {
        let ranges = self.ranges(text);
        let mut clean = text.to_owned();
        for range in ranges.into_iter().rev() {
            clean.replace_range(range, "");
        }
        clean
    }

    fn report(&self, memory: &[BrandFact]) -> String {
        let mut report = "# Brand-safe copy: what changed\n\n".to_owned();
        if self.removed.is_empty() {
            report.push_str(if facts(memory, "banned").next().is_none() {
                "No banned claims are saved in Brand Memory. No wording was removed.\n"
            } else {
                "No wording matched the banned claims in Brand Memory.\n"
            });
        }
        for (phrase, count) in &self.removed {
            report.push_str(&format!(
                "- Removed “{}” ({count}). No replacement claim was added.\n",
                phrase.split_whitespace().collect::<Vec<_>>().join(" ")
            ));
        }
        if let Some(tone) = facts(memory, "tone").next_back() {
            report.push_str(&format!(
                "\nSaved tone: {tone}. Tone was not rewritten or automatically certified.\n"
            ));
        }
        for asset in facts(memory, "asset") {
            let found = self.observed.to_lowercase().contains(&asset.to_lowercase());
            report.push_str(&format!(
                "- Locked asset “{asset}”: {}. No asset was replaced.\n",
                if found {
                    "reference found"
                } else {
                    "no matching text reference found"
                }
            ));
        }
        report
    }
}

fn fix_json(value: &mut serde_json::Value, review: &mut Review<'_>) {
    match value {
        serde_json::Value::String(text) => *text = review.clean(text),
        serde_json::Value::Array(values) => values.iter_mut().for_each(|v| fix_json(v, review)),
        serde_json::Value::Object(values) => values.values_mut().for_each(|v| fix_json(v, review)),
        _ => {}
    }
}

fn fix_email(text: &str, review: &mut Review<'_>) -> Result<String, ExportError> {
    let (headers, body, separator) = text
        .split_once("\r\n\r\n")
        .map(|(h, b)| (h, b, "\r\n"))
        .or_else(|| text.split_once("\n\n").map(|(h, b)| (h, b, "\n")))
        .ok_or(ExportError::Invalid)?;
    let mut fields: Vec<String> = vec![];
    for line in headers.split(separator) {
        if line.starts_with([' ', '\t']) {
            let field = fields.last_mut().ok_or(ExportError::Invalid)?;
            field.push_str(separator);
            field.push_str(line);
        } else {
            fields.push(line.to_owned());
        }
    }
    for field in &mut fields {
        let (name, value) = field.split_once(':').ok_or(ExportError::Invalid)?;
        let normalized = value.trim().to_ascii_lowercase();
        match name.to_ascii_lowercase().as_str() {
            "content-type" if normalized.split(';').next().map(str::trim) != Some("text/plain") => {
                return Err(ExportError::Invalid);
            }
            "content-transfer-encoding"
                if !matches!(normalized.as_str(), "7bit" | "8bit" | "binary") =>
            {
                return Err(ExportError::Invalid);
            }
            "subject" if normalized.contains("=?") => return Err(ExportError::Invalid),
            "subject" => *field = format!("{name}:{}", review.clean(value)),
            _ => {}
        }
    }
    Ok(format!(
        "{}{separator}{separator}{}",
        fields.join(separator),
        review.clean(body)
    ))
}

fn text_copy(bytes: Vec<u8>, kind: &str, review: &mut Review<'_>) -> Result<Vec<u8>, ExportError> {
    let text = String::from_utf8(bytes).map_err(|_| ExportError::Invalid)?;
    match kind {
        "json" => {
            let mut value = serde_json::from_str(&text).map_err(|_| ExportError::Invalid)?;
            fix_json(&mut value, review);
            serde_json::to_vec_pretty(&value).map_err(|_| ExportError::Write)
        }
        "csv" => {
            let mut reader = csv::ReaderBuilder::new()
                .has_headers(false)
                .from_reader(text.as_bytes());
            let mut writer = csv::Writer::from_writer(vec![]);
            for record in reader.records() {
                let record = record.map_err(|_| ExportError::Invalid)?;
                writer
                    .write_record(
                        record
                            .iter()
                            .map(|cell| export::csv_cell(&review.clean(cell))),
                    )
                    .map_err(|_| ExportError::Write)?;
            }
            writer.into_inner().map_err(|_| ExportError::Write)
        }
        "eml" => Ok(fix_email(&text, review)?.into_bytes()),
        _ => Ok(review.clean(&text).into_bytes()),
    }
}

fn office_part(name: &str) -> bool {
    (name.starts_with("word/") || name.starts_with("ppt/")) && name.ends_with(".xml")
}

fn office_copy(bytes: Vec<u8>, review: &mut Review<'_>) -> Result<Vec<u8>, ExportError> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|_| ExportError::Invalid)?;
    if archive.len() > 2_500
        || archive
            .decompressed_size()
            .is_none_or(|size| size > 128 * 1024 * 1024)
    {
        return Err(ExportError::TooLarge);
    }
    if !archive.file_names().any(|n| {
        n.is_ok_and(|n| matches!(n.as_ref(), "word/document.xml" | "ppt/presentation.xml"))
    }) {
        return Err(ExportError::Invalid);
    }
    let mut output = ZipWriter::new(Cursor::new(vec![]));
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|_| ExportError::Invalid)?;
        let name = entry.name().map_err(|_| ExportError::Invalid)?.into_owned();
        if !office_part(&name) {
            output
                .raw_copy_file(entry)
                .map_err(|_| ExportError::Write)?;
            continue;
        }
        let mut contents = String::new();
        entry
            .read_to_string(&mut contents)
            .map_err(|_| ExportError::Invalid)?;
        let contents = office_xml(&contents, review)?;
        output
            .start_file(name, options)
            .map_err(|_| ExportError::Write)?;
        output
            .write_all(contents.as_bytes())
            .map_err(|_| ExportError::Write)?;
    }
    Ok(output
        .finish()
        .map_err(|_| ExportError::Write)?
        .into_inner())
}

fn office_xml(source: &str, review: &mut Review<'_>) -> Result<String, ExportError> {
    let mut reader = Reader::from_str(source);
    let mut field = None;
    let mut nodes = Vec::<(Option<Range<usize>>, String)>::new();
    let mut edits = vec![];
    loop {
        let offset = reader.buffer_position() as usize;
        match reader.read_event().map_err(|_| ExportError::Invalid)? {
            Event::Start(tag)
                if matches!(
                    tag.name().as_ref(),
                    "w:t" | "a:t" | "w:delText" | "w:instrText" | "m:t"
                ) =>
            {
                field = Some(reader.buffer_position() as usize);
            }
            Event::End(tag)
                if matches!(
                    tag.name().as_ref(),
                    "w:t" | "a:t" | "w:delText" | "w:instrText" | "m:t"
                ) =>
            {
                let start = field.take().ok_or(ExportError::Invalid)?;
                let decoded = quick_xml::escape::unescape(&source[start..offset])
                    .map_err(|_| ExportError::Invalid)?;
                nodes.push((Some(start..offset), decoded.into_owned()));
            }
            Event::Empty(tag) | Event::Start(tag)
                if matches!(tag.name().as_ref(), "w:br" | "a:br") =>
            {
                nodes.push((None, "\n".into()));
            }
            Event::End(tag) if matches!(tag.name().as_ref(), "w:p" | "a:p" | "m:oMathPara") => {
                review_nodes(&mut nodes, review, &mut edits);
            }
            Event::Eof => {
                review_nodes(&mut nodes, review, &mut edits);
                break;
            }
            _ => {}
        }
    }
    let mut out = source.to_owned();
    for (range, replacement) in edits.into_iter().rev() {
        out.replace_range(range, &replacement);
    }
    Ok(out)
}

fn review_nodes(
    nodes: &mut Vec<(Option<Range<usize>>, String)>,
    review: &mut Review<'_>,
    edits: &mut Vec<(Range<usize>, String)>,
) {
    let paragraph = nodes
        .iter()
        .map(|(_, text)| text.as_str())
        .collect::<String>();
    if paragraph.is_empty() {
        nodes.clear();
        return;
    }
    let ranges = review.ranges(&paragraph);
    let mut start = 0;
    for (source, mut text) in nodes.drain(..) {
        let end = start + text.len();
        let mut changed = false;
        for range in ranges.iter().rev() {
            if range.start < end && range.end > start {
                text.replace_range(
                    range.start.max(start) - start..range.end.min(end) - start,
                    "",
                );
                changed = true;
            }
        }
        if changed && let Some(source) = source {
            edits.push((source, xml(&text)));
        }
        start = end;
    }
}

pub(crate) fn extract_office(path: &Path) -> Result<String, ExportError> {
    let filter = ClaimFilter(None);
    let mut review = Review::new(&filter);
    let mut zip =
        ZipArchive::new(Cursor::new(export::read(path)?)).map_err(|_| ExportError::Invalid)?;
    let mut names: Vec<_> = zip
        .file_names()
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| ExportError::Invalid)?
        .into_iter()
        .filter(|name| {
            *name == "word/document.xml"
                || (name.starts_with("ppt/slides/slide") && name.ends_with(".xml"))
        })
        .map(std::borrow::Cow::into_owned)
        .collect();
    names.sort_by_key(|name| (name.len(), name.clone()));
    for name in names {
        let entry = zip.by_name(&name).map_err(|_| ExportError::Invalid)?;
        let mut text = String::new();
        entry
            .take(export::INPUT_LIMIT + 1)
            .read_to_string(&mut text)
            .map_err(|_| ExportError::Invalid)?;
        if (text.len() + review.observed.len()) as u64 > export::INPUT_LIMIT {
            return Err(ExportError::TooLarge);
        }
        office_xml(&text, &mut review)?;
    }
    Ok(review.observed)
}

pub fn prepare(
    files: &[PathBuf],
    root: &Path,
    memory: &[BrandFact],
) -> Result<Output, ExportError> {
    let mut result = Output::new(export::unused_directory(root, "brand-safe")?);
    let filter = ClaimFilter::new(memory)?;
    let mut used = BTreeSet::new();
    for path in files.iter().filter(|path| supports(path)) {
        let mut review = Review::new(&filter);
        let kind = export::extension(path);
        let bytes = export::read(path)?;
        let fixed = if matches!(kind.as_str(), "docx" | "pptx") {
            office_copy(bytes, &mut review)?
        } else {
            text_copy(bytes, &kind, &mut review)?
        };
        let stem = path.file_stem().unwrap_or_default().to_string_lossy();
        let base = (1..=500)
            .map(|n| {
                if n == 1 {
                    format!("{stem}-brand-safe")
                } else {
                    format!("{stem}-{n}-brand-safe")
                }
            })
            .find(|base| used.insert(base.to_lowercase()))
            .ok_or(ExportError::Write)?;
        let report = review.report(memory);
        result.bytes(&format!("{base}.{kind}"), fixed);
        result.text(&format!("{base}-diff.md"), report.clone());
        if !result.copy.is_empty() {
            result.copy.push_str("\n\n");
        }
        result.copy.push_str(&report);
    }
    if result.steps.is_empty() {
        return Err(ExportError::Empty);
    }
    Ok(result)
}
