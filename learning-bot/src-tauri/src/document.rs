use anyhow::{bail, ensure, Context, Result};
use calamine::{open_workbook_auto_from_rs, DataType as _, Reader as _};
use quick_xml::{events::Event, Reader};
use std::io::{Cursor, Read};
use zip::ZipArchive;

const MAX_EXPANDED: u64 = 40_000_000;

pub fn supported(kind: &str) -> bool {
    matches!(
        kind,
        "docx"
            | "pptx"
            | "odt"
            | "epub"
            | "xls"
            | "xlsx"
            | "xlsb"
            | "ods"
            | "rtf"
            | "html"
            | "htm"
            | "xhtml"
    )
}

pub fn extract(kind: &str, bytes: &[u8]) -> Result<Vec<(String, String)>> {
    read(kind, bytes)
        .context("I couldn't read that document. Try saving it as a text PDF or pasting its text.")
}

pub(crate) fn checked_archive(bytes: &[u8]) -> Result<ZipArchive<Cursor<&[u8]>>> {
    let mut archive = ZipArchive::new(Cursor::new(bytes))?;
    ensure!(archive.len() <= 4096, "Too many entries");
    let mut remaining = MAX_EXPANDED;
    for i in 0..archive.len() {
        let size = archive.by_index_raw(i)?.size();
        ensure!(size <= remaining, "Too much expanded data");
        remaining -= size;
    }
    Ok(archive)
}

fn read(kind: &str, bytes: &[u8]) -> Result<Vec<(String, String)>> {
    match kind {
        "rtf" => {
            let rtf = rtf_parser::RtfDocument::try_from(std::str::from_utf8(bytes)?)
                .map_err(|error| anyhow::anyhow!("{error}"))?;
            Ok(vec![("Document".into(), rtf.get_text())])
        }
        "html" | "htm" | "xhtml" => {
            Ok(vec![("Document".into(), html2text::from_read(bytes, 100)?)])
        }
        "xls" | "xlsx" | "xlsb" | "ods" => {
            if kind != "xls" {
                checked_archive(bytes)?;
            }
            let mut workbook = open_workbook_auto_from_rs(Cursor::new(bytes))?;
            let mut sections = Vec::new();
            let mut size = 0;
            for name in workbook.sheet_names() {
                let sheet = workbook.worksheet_range(&name)?;
                for (index, row) in sheet.rows().enumerate() {
                    let line = row
                        .iter()
                        .map(ToString::to_string)
                        .collect::<Vec<_>>()
                        .join(" | ");
                    if row.iter().all(calamine::Data::is_empty) {
                        continue;
                    }
                    size += line.len();
                    ensure!(size as u64 <= MAX_EXPANDED, "Too much worksheet text");
                    sections.push((
                        format!(
                            "{name}, row {}",
                            sheet.start().map_or(0, |(r, _)| r) as usize + index + 1
                        ),
                        line,
                    ));
                }
            }
            Ok(sections)
        }
        "docx" | "pptx" | "odt" | "epub" => {
            let mut archive = checked_archive(bytes)?;
            let mut entries = archive
                .file_names()
                .filter_map(Result::ok)
                .filter_map(|name| {
                    let slide = || {
                        name.strip_prefix("ppt/slides/slide")?
                            .strip_suffix(".xml")?
                            .parse::<usize>()
                            .ok()
                    };
                    let order = match kind {
                        "docx" if name == "word/document.xml" => 0,
                        "odt" if name == "content.xml" => 0,
                        "pptx" => slide()?,
                        "epub"
                            if [".xhtml", ".html", ".htm"]
                                .iter()
                                .any(|ext| name.ends_with(ext)) =>
                        {
                            0
                        }
                        _ => return None,
                    };
                    Some((order, name.into_owned()))
                })
                .collect::<Vec<_>>();
            entries.sort_unstable();
            let mut sections = Vec::new();
            let mut remaining = MAX_EXPANDED;
            for (order, name) in entries {
                let mut data = Vec::new();
                archive
                    .by_name(&name)?
                    .take(remaining + 1)
                    .read_to_end(&mut data)?;
                ensure!(data.len() as u64 <= remaining, "Too much expanded data");
                remaining -= data.len() as u64;
                if kind == "epub" {
                    sections.push((
                        name.rsplit('/').next().unwrap_or(&name).to_owned(),
                        html2text::from_read(data.as_slice(), 100)?,
                    ));
                } else {
                    let location = if kind == "pptx" {
                        format!("Slide {order}")
                    } else {
                        "Document".into()
                    };
                    sections.push((location, xml_text(kind, &data)?));
                }
            }
            Ok(sections)
        }
        _ => bail!("Unsupported document"),
    }
}

fn xml_text(kind: &str, bytes: &[u8]) -> Result<String> {
    let mut reader = Reader::from_reader(bytes);
    let mut text = String::new();
    let mut depth = 0u32;
    let mut text_at = None;
    loop {
        match reader.read_event()? {
            Event::Start(tag) => {
                depth += 1;
                let name = tag.name();
                if match kind {
                    "odt" => matches!(name.as_ref(), "text:p" | "text:h"),
                    _ => matches!(name.as_ref(), "w:t" | "a:t"),
                } && text_at.is_none()
                {
                    text_at = Some(depth);
                }
            }
            Event::Text(value) if text_at.is_some() => text.push_str(&value),
            Event::CData(value) if text_at.is_some() => text.push_str(&value),
            Event::GeneralRef(value) if text_at.is_some() => {
                if let Some(value) = value.resolve_char_ref()? {
                    text.push(value);
                } else if let Some(value) = quick_xml::escape::resolve_predefined_entity(&value) {
                    text.push_str(value);
                }
            }
            Event::Empty(tag)
                if matches!(
                    tag.name().as_ref(),
                    "w:tab" | "a:br" | "w:br" | "text:s" | "text:tab" | "text:line-break"
                ) =>
            {
                text.push(' ')
            }
            Event::End(tag) => {
                if text_at == Some(depth) {
                    text_at = None;
                }
                if matches!(tag.name().as_ref(), "w:p" | "a:p" | "text:p" | "text:h") {
                    text.push('\n');
                }
                depth = depth.saturating_sub(1);
            }
            Event::DocType(_) => bail!("Document types aren't needed"),
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::{write::SimpleFileOptions, ZipWriter};

    #[test]
    fn extracts_office_text_and_slide_numbers_without_markup() {
        for (kind, name, body, location) in [
            (
                "docx",
                "word/document.xml",
                "<w:p><w:r><w:t>Water &amp; salt</w:t></w:r></w:p>",
                "Document",
            ),
            (
                "pptx",
                "ppt/slides/slide12.xml",
                "<a:p><a:r><a:t>Water &amp; salt</a:t></a:r></a:p>",
                "Slide 12",
            ),
            (
                "odt",
                "content.xml",
                "<text:p>Water &amp; <text:span>salt</text:span></text:p>",
                "Document",
            ),
            (
                "epub",
                "book/chapter.xhtml",
                "<p>Water &amp; salt</p>",
                "chapter.xhtml",
            ),
        ] {
            let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
            let bytes = zip.finish().unwrap().into_inner();
            assert_eq!(
                extract(kind, &bytes).unwrap(),
                [(location.into(), "Water & salt\n".into())]
            );
        }
    }

    #[test]
    fn reads_local_html_and_rtf_as_text() {
        let html = extract("html", b"<p>Local <b>text</b></p><script>ignored</script>").unwrap();
        assert!(html[0].1.contains("Local") && !html[0].1.contains("ignored"));
        let rtf = extract(
            "rtf",
            br"{\rtf1\ansi{\fonttbl\f0\fswiss Helvetica;}\f0\pard Local {\b text}.\par}",
        )
        .unwrap();
        assert_eq!(rtf[0].1, "Local text.");
    }
}
