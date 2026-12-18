use anyhow::{bail, ensure, Context, Result};
use calamine::{open_workbook_auto_from_rs, DataType as _, Reader as _};
use quick_xml::{events::Event, Reader, XmlVersion};
use std::{
    collections::HashMap,
    io::{Cursor, Read},
};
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
            | "csv"
            | "tsv"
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
        "csv" | "tsv" => {
            let mut reader = csv::ReaderBuilder::new()
                .has_headers(false)
                .delimiter(if kind == "tsv" { b'\t' } else { b',' })
                .flexible(true)
                .from_reader(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes));
            let mut records = reader.records();
            let Some(first) = records.next().transpose()? else { return Ok(vec![]) };
            let records = std::iter::once(Ok(first.clone())).chain(records);
            let mut sections = Vec::new();
            let has_headers = first.iter().any(|cell| !cell.trim().is_empty())
                && first.iter().all(|cell| !cell.trim().chars().next().is_some_and(|c| c.is_ascii_digit()));
            let headers = if has_headers { first.iter().map(str::to_owned).collect() } else { Vec::new() };
            let mut size = 0;
            for row in records.skip(usize::from(has_headers)) {
                let row = row?;
                let line = format_table_row(&headers, row.iter());
                if !line.is_empty() {
                    size += line.len();
                    ensure!(size as u64 <= MAX_EXPANDED, "Too much spreadsheet text");
                    sections.push((format!("Row {}", row.position().map_or(1, |pos| pos.line())), line));
                }
            }
            if sections.is_empty() && has_headers {
                sections.push(("Row 1".into(), format_table_row(&[], first.iter())));
            }
            Ok(sections)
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
                let styles = workbook.worksheet_style(&name).ok();
                let (first_row, first_col) = sheet.start().unwrap_or_default();
                let mut headers = Vec::new();
                let mut first_nonempty = true;
                for (index, row) in sheet.rows().enumerate() {
                    if row.iter().all(calamine::Data::is_empty) {
                        continue;
                    }
                    let row_index = first_row + index as u32;
                    let values = row
                        .iter()
                        .enumerate()
                        .map(|(column, value)| {
                            let format = styles
                                .as_ref()
                                .and_then(|styles| {
                                    styles.get((row_index, first_col + column as u32))
                                })
                                .and_then(|style| style.number_format.as_ref());
                            cell_text(value, format.map(|format| format.format_code.as_str()))
                        })
                        .collect::<Vec<_>>();
                    let may_have_headers = std::mem::take(&mut first_nonempty) && sheet.height() > index + 1;
                    if may_have_headers
                        && row.iter().all(|value| value.is_empty() || matches!(value, calamine::Data::String(_)))
                    {
                        headers = values;
                        continue;
                    }
                    let line = format_table_row(&headers, values.iter().map(String::as_str));
                    size += line.len();
                    ensure!(size as u64 <= MAX_EXPANDED, "Too much worksheet text");
                    sections.push((format!("{name}, row {}", row_index + 1), line));
                }
            }
            Ok(sections)
        }
        "docx" | "pptx" | "odt" | "epub" => {
            let mut archive = checked_archive(bytes)?;
            let mut remaining = MAX_EXPANDED;
            let mut entries = if kind == "pptx" {
                presentation_slides(&mut archive, &mut remaining)?
            } else {
                archive
                    .file_names()
                    .filter_map(Result::ok)
                    .filter_map(|name| {
                        let order = match kind {
                            "docx" if name == "word/document.xml" => 0,
                            "odt" if name == "content.xml" => 0,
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
                    .collect::<Vec<_>>()
            };
            entries.sort_unstable();
            let mut sections = Vec::new();
            for (order, name) in entries {
                let data = archive_part(&mut archive, &name, &mut remaining)?;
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

fn format_table_row<'a>(headers: &[String], row: impl IntoIterator<Item = &'a str>) -> String {
    row.into_iter().enumerate().filter_map(|(col, value)| {
        let value = value.split_whitespace().collect::<Vec<_>>().join(" ");
        if value.is_empty() {
            return None;
        }
        let label = headers.get(col).map(|name| name.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| format!("Column {}", col + 1));
        Some(format!("{label}: {value}"))
    }).collect::<Vec<_>>().join(" · ")
}

fn archive_part(
    archive: &mut ZipArchive<Cursor<&[u8]>>,
    name: &str,
    remaining: &mut u64,
) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    archive
        .by_name(name)?
        .take(*remaining + 1)
        .read_to_end(&mut data)?;
    ensure!(data.len() as u64 <= *remaining, "Too much expanded data");
    *remaining -= data.len() as u64;
    Ok(data)
}

fn presentation_relationships(
    xml: &[u8],
    base: &str,
    relationship: &str,
    remaining: &mut u64,
) -> Result<HashMap<String, String>> {
    let mut targets = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    loop {
        match reader.read_event()? {
            Event::Start(tag) | Event::Empty(tag)
                if tag.local_name().as_ref() == "Relationship" =>
            {
                let id = tag.try_get_attribute("Id")?;
                let target = tag.try_get_attribute("Target")?;
                let kind = tag.try_get_attribute("Type")?;
                if let (Some(id), Some(target), Some(kind)) = (id, target, kind) {
                    let mode = tag.try_get_attribute("TargetMode")?;
                    if kind
                        .normalized_value(XmlVersion::Implicit1_0)?
                        .rsplit('/')
                        .next()
                        == Some(relationship)
                        && mode
                            .map(|mode| mode.normalized_value(XmlVersion::Implicit1_0))
                            .transpose()?
                            .as_deref()
                            != Some("External")
                    {
                        let target = target.normalized_value(XmlVersion::Implicit1_0)?;
                        let absolute = target.strip_prefix('/');
                        let mut parts = if absolute.is_some() {
                            vec![]
                        } else {
                            base.split('/').filter(|part| !part.is_empty()).collect()
                        };
                        for part in absolute.unwrap_or(&target).split('/') {
                            match part {
                                "" | "." => {}
                                ".." => {
                                    ensure!(
                                        parts.pop().is_some(),
                                        "Invalid presentation part path"
                                    );
                                }
                                _ => parts.push(part),
                            }
                        }
                        let path = parts.join("/");
                        *remaining = remaining
                            .checked_sub(path.len() as u64)
                            .context("Too much expanded data")?;
                        targets.insert(
                            id.normalized_value(XmlVersion::Implicit1_0)?.into_owned(),
                            path,
                        );
                    }
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(targets)
}

fn presentation_part(
    archive: &mut ZipArchive<Cursor<&[u8]>>,
    remaining: &mut u64,
) -> Result<String> {
    if archive.index_for_name("_rels/.rels").is_some() {
        let root = archive_part(archive, "_rels/.rels", remaining)?;
        let mut targets =
            presentation_relationships(&root, "", "officeDocument", remaining)?.into_values();
        let main = targets
            .next()
            .context("Missing presentation relationship")?;
        ensure!(
            targets.next().is_none(),
            "Multiple presentation relationships"
        );
        Ok(main)
    } else {
        Ok("ppt/presentation.xml".to_owned())
    }
}

fn presentation_slides(
    archive: &mut ZipArchive<Cursor<&[u8]>>,
    remaining: &mut u64,
) -> Result<Vec<(usize, String)>> {
    let main = match presentation_part(archive, remaining) {
        Ok(main) if archive.index_for_name(&main).is_some() => main,
        _ => {
            return Ok(archive
                .file_names()
                .filter_map(Result::ok)
                .filter_map(|name| {
                    let order = name
                        .strip_prefix("ppt/slides/slide")?
                        .strip_suffix(".xml")?
                        .parse()
                        .ok()?;
                    Some((order, name.into_owned()))
                })
                .collect());
        }
    };
    let (base, filename) = main.rsplit_once('/').unwrap_or(("", &main));
    let rels = if base.is_empty() {
        format!("_rels/{filename}.rels")
    } else {
        format!("{base}/_rels/{filename}.rels")
    };
    let presentation = archive_part(archive, &main, remaining)?;
    let relationships = archive_part(archive, &rels, remaining)?;
    let targets = presentation_relationships(&relationships, base, "slide", remaining)?;
    let mut slides = Vec::new();
    let mut reader = quick_xml::NsReader::from_reader(presentation.as_slice());
    loop {
        match reader.read_event()? {
            Event::Start(tag) | Event::Empty(tag) if tag.local_name().as_ref() == "sldId" => {
                for attribute in tag.attributes() {
                    let attribute = attribute?;
                    let (namespace, local) = reader.resolver().resolve_attribute(attribute.key);
                    if local.as_ref() != "id"
                        || !matches!(namespace, quick_xml::name::ResolveResult::Bound(ns) if ns.as_ref().ends_with("/relationships"))
                    {
                        continue;
                    }
                    let id = attribute.normalized_value(XmlVersion::Implicit1_0)?;
                    let target = targets
                        .get(id.as_ref())
                        .context("Missing slide relationship")?;
                    let cost = (std::mem::size_of::<(usize, String)>() + target.len()) as u64;
                    *remaining = remaining
                        .checked_sub(cost)
                        .context("Too much expanded data")?;
                    slides.push((slides.len() + 1, target.clone()));
                    break;
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(slides)
}

fn time_only_format(code: &str) -> bool {
    let mut quoted = false;
    let mut bracketed = false;
    let mut has_time = false;
    let mut chars = code.chars();
    while let Some(c) = chars.next() {
        match c.to_ascii_lowercase() {
            '"' if !bracketed => quoted = !quoted,
            '[' if !quoted => bracketed = true,
            ']' if !quoted => bracketed = false,
            _ if quoted || bracketed => {}
            '\\' | '_' | '*' => {
                chars.next();
            }
            ';' => break,
            'y' | 'd' => return false,
            'h' | 's' => has_time = true,
            _ => {}
        }
    }
    has_time
}

fn cell_text(cell: &calamine::Data, format: Option<&str>) -> String {
    let calamine::Data::DateTime(value) = cell else {
        return cell.to_string();
    };
    let serial = value.as_f64();
    if !serial.is_finite() {
        return cell.to_string();
    }
    if value.is_duration() {
        let milliseconds = (serial.abs() * 86_400_000.0).round() as u64;
        let sign = if serial < 0.0 { "-" } else { "" };
        return format!(
            "{sign}{:02}:{:02}:{:02}.{:03}",
            milliseconds / 3_600_000,
            milliseconds / 60_000 % 60,
            milliseconds / 1000 % 60,
            milliseconds % 1000
        );
    }
    let (year, month, day, hour, minute, second, millis) = value.to_ymd_hms_milli();
    let date = format!("{year:04}-{month:02}-{day:02}");
    let time = if millis == 0 {
        format!("{hour:02}:{minute:02}:{second:02}")
    } else {
        format!("{hour:02}:{minute:02}:{second:02}.{millis:03}")
    };
    if format.map_or_else(|| (0.0..1.0).contains(&serial), time_only_format) {
        time
    } else if (hour, minute, second, millis) == (0, 0, 0, 0) {
        date
    } else {
        format!("{date} {time}")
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
            Event::Empty(tag) if matches!(tag.name().as_ref(), "w:br" | "w:cr") => text.push('\n'),
            Event::Empty(tag)
                if matches!(
                    tag.name().as_ref(),
                    "w:tab" | "a:br" | "text:s" | "text:tab" | "text:line-break"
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
    fn preserves_word_soft_line_breaks_in_forms() {
        let text = xml_text("docx", br#"<w:p><w:r><w:t>First question?</w:t><w:br/><w:t>Second question?</w:t><w:cr/><w:t>Third?</w:t></w:r></w:p>"#).unwrap();
        assert_eq!(text, "First question?\nSecond question?\nThird?\n");
    }

    #[test]
    fn renders_spreadsheet_dates_times_and_durations() {
        use calamine::{Data, ExcelDateTime, ExcelDateTimeType::*};
        for (serial, kind, format, expected) in [
            (45943.0, DateTime, None, "2025-10-13"),
            (
                45943.5,
                DateTime,
                Some("yyyy-mm-dd h:mm"),
                "2025-10-13 12:00:00",
            ),
            (0.5, DateTime, None, "12:00:00"),
            (
                45943.5,
                DateTime,
                Some(r#"[$-409]h:mm "day shift""#),
                "12:00:00",
            ),
            (45943.0, DateTime, Some("h:mm:ss"), "00:00:00"),
            (1.5, TimeDelta, Some("[h]:mm:ss"), "36:00:00.000"),
        ] {
            assert_eq!(
                cell_text(
                    &Data::DateTime(ExcelDateTime::new(serial, kind, false)),
                    format
                ),
                expected
            );
        }
    }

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
                "Slide 1",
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
            if kind == "pptx" {
                zip.start_file("ppt/presentation.xml", SimpleFileOptions::default())
                    .unwrap();
                zip.write_all(br#"<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="257" r:id="rId2"/><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>"#).unwrap();
                zip.start_file(
                    "ppt/_rels/presentation.xml.rels",
                    SimpleFileOptions::default(),
                )
                .unwrap();
                zip.write_all(br#"<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide12.xml"/></Relationships>"#).unwrap();
                zip.start_file("ppt/slides/slide1.xml", SimpleFileOptions::default())
                    .unwrap();
                zip.write_all(b"<a:p><a:r><a:t>Second</a:t></a:r></a:p>")
                    .unwrap();
            }
            let bytes = zip.finish().unwrap().into_inner();
            let mut expected = vec![(location.into(), "Water & salt\n".into())];
            if kind == "pptx" {
                expected.push(("Slide 2".into(), "Second\n".into()));
            }
            assert_eq!(extract(kind, &bytes).unwrap(), expected);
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

    #[test]
    fn repeated_slide_targets_count_toward_the_expansion_limit() {
        let slides = r#"<p:sldId r:id="slide"/>"#.repeat(4);
        let presentation = format!(
            r#"<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst>{slides}</p:sldIdLst></p:presentation>"#
        );
        let path = format!("slides/{}.xml", "x".repeat(1024));
        let relationships = format!(
            r#"<Relationships><Relationship Id="slide" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="{path}"/></Relationships>"#
        );
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, body) in [
            ("ppt/presentation.xml", &presentation),
            ("ppt/_rels/presentation.xml.rels", &relationships),
        ] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        let bytes = zip.finish().unwrap().into_inner();
        let mut archive = checked_archive(&bytes).unwrap();
        let mut budget = (presentation.len() + relationships.len() + path.len() + 2048) as u64;
        let error = presentation_slides(&mut archive, &mut budget).unwrap_err();
        assert_eq!(error.to_string(), "Too much expanded data");
    }

    #[test]
    fn follows_the_package_relationship_to_a_nonstandard_presentation_part() {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, body) in [
            (
                "_rels/.rels",
                r#"<Relationships><Relationship Id="deck" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/deck/custom.xml"/></Relationships>"#,
            ),
            (
                "deck/custom.xml",
                r#"<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId r:id="slide"/></p:sldIdLst></p:presentation>"#,
            ),
            (
                "deck/_rels/custom.xml.rels",
                r#"<Relationships><Relationship Id="slide" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../photos/slide.xml"/></Relationships>"#,
            ),
            (
                "photos/slide.xml",
                "<a:p><a:r><a:t>Custom deck</a:t></a:r></a:p>",
            ),
        ] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        let bytes = zip.finish().unwrap().into_inner();
        assert_eq!(
            extract("pptx", &bytes).unwrap(),
            [("Slide 1".into(), "Custom deck\n".into())]
        );
    }

    #[test]
    fn falls_back_to_part_numbers_when_the_presentation_target_does_not_match() {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, body) in [
            (
                "_rels/.rels",
                r#"<Relationships><Relationship Id="deck" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="PPT/Presentation.xml"/></Relationships>"#,
            ),
            ("ppt/presentation.xml", "<p:presentation/>"),
            (
                "ppt/slides/slide12.xml",
                "<a:p><a:r><a:t>Later</a:t></a:r></a:p>",
            ),
            (
                "ppt/slides/slide2.xml",
                "<a:p><a:r><a:t>Earlier</a:t></a:r></a:p>",
            ),
        ] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        let bytes = zip.finish().unwrap().into_inner();
        assert_eq!(
            extract("pptx", &bytes).unwrap(),
            [
                ("Slide 2".into(), "Earlier\n".into()),
                ("Slide 12".into(), "Later\n".into()),
            ]
        );
    }
}
