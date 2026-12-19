use crate::{
    brain::Brain,
    library::{Citation, Library},
};
use anyhow::{ensure, Result};
use serde::Serialize;
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, ZipWriter};

#[derive(Clone, Debug, Serialize)]
pub struct Slide {
    pub title: String,
    pub bullets: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct BuiltOutput {
    pub title: String,
    pub format: String,
    pub slide_count: usize,
    pub preview: String,
    pub citations: Vec<Citation>,
    #[serde(skip)]
    pub bytes: Vec<u8>,
}

pub fn draft_topic(input: &str) -> Result<&str> {
    let topic = input.trim();
    ensure!(
        !topic.is_empty() && topic.chars().take(1601).count() <= 1600,
        "Enter a topic of up to 1,600 characters for your draft."
    );
    Ok(topic)
}

pub fn fields(text: &str) -> Result<Vec<String>> {
    ensure!(
        text.chars().take(16_001).count() <= 16_000,
        "Use up to 16,000 characters for your form fields."
    );
    let fields = text
        .lines()
        .map(str::trim)
        .map(|line| line.trim_end_matches('_').trim())
        .filter(|line| !line.is_empty() && line.chars().any(char::is_alphanumeric))
        .map(|line| line.chars().take(160).collect::<String>())
        .take(21)
        .collect::<Vec<_>>();
    ensure!(
        !fields.is_empty(),
        "Paste the fields or questions, one per line."
    );
    ensure!(fields.len() <= 20, "Try up to 20 fields at a time.");
    Ok(fields)
}

pub fn document_fields(text: &str) -> Result<Vec<String>> {
    let mut candidates = Vec::new();
    let mut previous: Option<(usize, &str)> = None;
    for (index, line) in text.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if line.chars().all(|c| c == '_' || c.is_whitespace()) {
            if let Some((label_index, label)) = previous.take() {
                if candidates
                    .last()
                    .is_none_or(|(last, _)| *last != label_index)
                {
                    candidates.push((label_index, label.to_owned()));
                }
            }
        } else {
            if line.ends_with(['?', ':']) || line.contains("___") {
                let question = previous
                    .filter(|(i, prior)| {
                        *i + 1 == index
                            && line.ends_with('?')
                            && !prior.ends_with(['?', ':', '.', '!'])
                            && !prior.contains("___")
                    })
                    .map_or_else(|| line.to_owned(), |(_, prior)| format!("{prior} {line}"));
                candidates.push((index, question));
            }
            previous = Some((index, line));
        }
    }
    if candidates.is_empty() {
        fields(text)
    } else {
        fields(
            &candidates
                .into_iter()
                .map(|(_, label)| label)
                .collect::<Vec<_>>()
                .join("\n"),
        )
    }
}

fn xml_clean(text: &str) -> String {
    let cleaned: String = text
        .chars()
        .filter(|&c| matches!(c, '\t' | '\n' | '\r' | '\u{20}'..='\u{d7ff}' | '\u{e000}'..='\u{fffd}' | '\u{10000}'..='\u{10ffff}'))
        .collect();
    quick_xml::escape::escape(&cleaned).into_owned()
}

pub fn docx(text: &str) -> Result<Vec<u8>> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, body) in [
        (
            "[Content_Types].xml",
            r#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#,
        ),
        (
            "_rels/.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#,
        ),
    ] {
        zip.start_file(name, SimpleFileOptions::default())?;
        zip.write_all(body.as_bytes())?;
    }
    zip.start_file("word/document.xml", SimpleFileOptions::default())?;
    zip.write_all(br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>"#)?;
    for line in text.split('\n') {
        write!(
            zip,
            r#"<w:p><w:r><w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,
            xml_clean(line)
        )?;
    }
    zip.write_all(b"</w:body></w:document>")?;
    Ok(zip.finish()?.into_inner())
}

pub fn docx_structured(title: &str, subtitle: &str, slides: &[Slide]) -> Result<Vec<u8>> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, body) in [
        (
            "[Content_Types].xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#,
        ),
        (
            "_rels/.rels",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#,
        ),
    ] {
        zip.start_file(name, SimpleFileOptions::default())?;
        zip.write_all(body.as_bytes())?;
    }
    zip.start_file("word/document.xml", SimpleFileOptions::default())?;
    zip.write_all(br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>"#)?;
    write!(
        zip,
        r#"<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="7F000A"/><w:sz w:val="44"/></w:rPr><w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,
        xml_clean(title)
    )?;
    write!(
        zip,
        r#"<w:p><w:pPr><w:spacing w:after="240"/></w:pPr><w:r><w:rPr><w:color w:val="555555"/><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,
        xml_clean(subtitle)
    )?;
    for section in slides {
        write!(
            zip,
            r#"<w:p><w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="B0000E"/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,
            xml_clean(&section.title)
        )?;
        for bullet in &section.bullets {
            write!(
                zip,
                r#"<w:p><w:pPr><w:spacing w:after="80"/><w:ind w:left="360"/></w:pPr><w:r><w:rPr><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">• {}</w:t></w:r></w:p>"#,
                xml_clean(bullet)
            )?;
        }
    }
    zip.write_all(b"</w:body></w:document>")?;
    Ok(zip.finish()?.into_inner())
}

pub fn pptx(title: &str, subtitle: &str, slides: &[Slide]) -> Result<Vec<u8>> {
    ensure!(!slides.is_empty(), "Add at least one slide.");
    let total_slides = slides.len() + 1; // Cover slide + content slides
    ensure!(total_slides <= (i32::MAX as usize) - 255, "Too many slides.");
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));

    // [Content_Types].xml
    let mut ct = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>"#,
    );
    for i in 1..=total_slides {
        ct.push_str(&format!(
            r#"<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>"#
        ));
    }
    ct.push_str("</Types>");
    zip.start_file("[Content_Types].xml", SimpleFileOptions::default())?;
    zip.write_all(ct.as_bytes())?;

    // _rels/.rels
    zip.start_file("_rels/.rels", SimpleFileOptions::default())?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>"#,
    )?;

    // ppt/presentation.xml
    let mut pres = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>"#,
    );
    for i in 1..=total_slides {
        let sld_id = 255 + i;
        let rid = i + 1;
        pres.push_str(&format!(r#"<p:sldId id="{sld_id}" r:id="rId{rid}"/>"#));
    }
    pres.push_str(r#"</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>"#);
    zip.start_file("ppt/presentation.xml", SimpleFileOptions::default())?;
    zip.write_all(pres.as_bytes())?;

    // ppt/_rels/presentation.xml.rels
    let mut pres_rels = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>"#,
    );
    for i in 1..=total_slides {
        let rid = i + 1;
        pres_rels.push_str(&format!(
            r#"<Relationship Id="rId{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{i}.xml"/>"#
        ));
    }
    pres_rels.push_str("</Relationships>");
    zip.start_file("ppt/_rels/presentation.xml.rels", SimpleFileOptions::default())?;
    zip.write_all(pres_rels.as_bytes())?;

    // Theme, Master, Layout
    zip.start_file("ppt/theme/theme1.xml", SimpleFileOptions::default())?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="PocketBot"><a:themeElements><a:clrScheme name="PocketBot"><a:dk1><a:srgbClr val="1A1115"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="7F000A"/></a:dk2><a:lt2><a:srgbClr val="FAF5F6"/></a:lt2><a:accent1><a:srgbClr val="B0000E"/></a:accent1><a:accent2><a:srgbClr val="7F000A"/></a:accent2><a:accent3><a:srgbClr val="444444"/></a:accent3><a:accent4><a:srgbClr val="888888"/></a:accent4><a:accent5><a:srgbClr val="D94B5C"/></a:accent5><a:accent6><a:srgbClr val="2B1019"/></a:accent6><a:hlink><a:srgbClr val="B0000E"/></a:hlink><a:folHlink><a:srgbClr val="7F000A"/></a:folHlink></a:clrScheme><a:fontScheme name="PocketBot"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="PocketBot"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>"#,
    )?;

    zip.start_file("ppt/slideMasters/slideMaster1.xml", SimpleFileOptions::default())?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>"#,
    )?;

    zip.start_file("ppt/slideMasters/_rels/slideMaster1.xml.rels", SimpleFileOptions::default())?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>"#,
    )?;

    zip.start_file("ppt/slideLayouts/slideLayout1.xml", SimpleFileOptions::default())?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sldLayout>"#,
    )?;

    zip.start_file("ppt/slideLayouts/_rels/slideLayout1.xml.rels", SimpleFileOptions::default())?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>"#,
    )?;

    let slide_rel = br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>"#;

    // Slide 1: Cover slide (Dark red background #7F000A, white title & subtitle)
    let cover_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="7F000A"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="914400" y="2100000"/><a:ext cx="10363200" cy="1800000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="4400" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>{}</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Subtitle"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="914400" y="4050000"/><a:ext cx="10363200" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2000"><a:solidFill><a:srgbClr val="FFD6DC"/></a:solidFill></a:rPr><a:t>{}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>"#,
        xml_clean(title),
        xml_clean(subtitle)
    );
    zip.start_file("ppt/slides/slide1.xml", SimpleFileOptions::default())?;
    zip.write_all(cover_xml.as_bytes())?;
    zip.start_file("ppt/slides/_rels/slide1.xml.rels", SimpleFileOptions::default())?;
    zip.write_all(slide_rel)?;

    // Slides 2..N: Content slides (Clean white background, dark red accent bar, bold title, bullet list)
    for (idx, slide) in slides.iter().enumerate() {
        let num = idx + 2;
        let mut bullets_xml = String::new();
        for bullet in &slide.bullets {
            bullets_xml.push_str(&format!(
                r#"<a:p><a:pPr marL="285750" indent="-285750"><a:spcBef><a:spcPts val="1000"/></a:spcBef><a:buChar char="•"/></a:pPr><a:r><a:rPr lang="en-US" sz="1800"><a:solidFill><a:srgbClr val="222222"/></a:solidFill></a:rPr><a:t>{}</a:t></a:r></a:p>"#,
                xml_clean(bullet)
            ));
        }
        if bullets_xml.is_empty() {
            bullets_xml.push_str("<a:p/>");
        }
        let slide_xml = format!(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="AccentBar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="150000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="B0000E"/></a:solidFill></p:spPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="SlideTitle"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="762000" y="420000"/><a:ext cx="10668000" cy="800000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2800" b="1"><a:solidFill><a:srgbClr val="7F000A"/></a:solidFill></a:rPr><a:t>{}</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="4" name="Body"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="762000" y="1350000"/><a:ext cx="10668000" cy="4800000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>{}</p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="5" name="Footer"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="762000" y="6300000"/><a:ext cx="10668000" cy="360000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1100"><a:solidFill><a:srgbClr val="777777"/></a:solidFill></a:rPr><a:t>Like Polling + Pocket Bot · Slide {} of {}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>"#,
            xml_clean(&slide.title),
            bullets_xml,
            num,
            total_slides
        );
        zip.start_file(
            format!("ppt/slides/slide{num}.xml"),
            SimpleFileOptions::default(),
        )?;
        zip.write_all(slide_xml.as_bytes())?;
        zip.start_file(
            format!("ppt/slides/_rels/slide{num}.xml.rels"),
            SimpleFileOptions::default(),
        )?;
        zip.write_all(slide_rel)?;
    }

    Ok(zip.finish()?.into_inner())
}

pub(crate) fn readable_lines(text: &str) -> Vec<String> {
    text.lines().filter_map(|line| {
        let line = line.trim();
        let stripped = line.trim_start_matches('#');
        let line = if stripped.len() != line.len() && stripped.starts_with(char::is_whitespace) {
            stripped.trim().trim_end_matches('#').trim_end()
        } else {
            line
        };
        let line = line.strip_prefix("- ").or_else(|| line.strip_prefix("* ")).unwrap_or(line);
        (!line.is_empty()).then(|| line.to_owned())
    }).collect()
}

pub fn build_output(
    library: &Library,
    _brain: &Brain,
    topic: &str,
    format: &str,
) -> Result<BuiltOutput> {
    let topic = readable_lines(draft_topic(topic)?).join(" ");
    let topic = topic.as_str();
    ensure!(!topic.is_empty(), "Enter a topic for your draft.");
    ensure!(
        matches!(format, "txt" | "docx" | "pptx"),
        "Choose Text (.txt), Word (.docx), or PowerPoint (.pptx)."
    );
    let citations = library.retrieve_for_output(topic)?;
    ensure!(
        !citations.is_empty(),
        "Drop at least one file first before creating an output."
    );

    let subtitle = format!(
        "Generated locally by Like Polling + Pocket Bot · Based on {} source {}",
        citations.len(),
        if citations.len() == 1 {
            "passage"
        } else {
            "passages"
        }
    );

    let mut slides: Vec<Slide> = Vec::new();
    let overview_bullets: Vec<String> = citations
        .iter()
        .take(5)
        .map(|c| {
            let clean = readable_lines(&c.excerpt).into_iter().next().unwrap_or_default();
            let snippet: String = clean.chars().take(150).collect();
            format!("{} ({}) [{}]", snippet.trim_end(), c.title, c.label)
        })
        .collect();
    slides.push(Slide {
        title: "Key Takeaways".into(),
        bullets: overview_bullets,
    });

fn split_sentences(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let bytes = text.as_bytes();
    let mut start = 0;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        let is_break = if b == b'\n' {
            true
        } else if matches!(b, b'.' | b'!' | b'?') {
            let prev_digit = i > 0 && bytes[i - 1].is_ascii_digit();
            let next_digit = i + 1 < bytes.len() && bytes[i + 1].is_ascii_digit();
            let mut end_idx = i + 1;
            while end_idx < bytes.len() && matches!(bytes[end_idx], b'"' | b'\'' | b')' | b']') {
                end_idx += 1;
            }
            !(b == b'.' && prev_digit && next_digit)
                && (end_idx == bytes.len() || bytes[end_idx].is_ascii_whitespace())
        } else {
            false
        };
        if is_break {
            let mut end = if b == b'\n' { i } else { i + 1 };
            if b != b'\n' {
                while end < bytes.len() && matches!(bytes[end], b'"' | b'\'' | b')' | b']') {
                    end += 1;
                }
            }
            let seg = text[start..end].trim();
            if !seg.is_empty() {
                out.push(seg);
            }
            start = if b == b'\n' { i + 1 } else { end };
            i = start;
            continue;
        }
        i += 1;
    }
    if start < text.len() {
        let seg = text[start..].trim();
        if !seg.is_empty() {
            out.push(seg);
        }
    }
    out
}
    let topic_terms: std::collections::HashSet<String> = topic
        .to_ascii_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 2 && !matches!(*w, "in" | "of" | "to" | "on" | "at" | "by" | "or" | "an" | "is" | "as" | "the" | "and" | "for"))
        .map(str::to_owned)
        .collect();
    for c in &citations {
        let clean = readable_lines(&c.excerpt);
        let mut candidates: Vec<(usize, usize, &str)> = clean
            .iter()
            .flat_map(|line| {
                if line.contains(" · ") {
                    vec![line.as_str()]
                } else {
                    split_sentences(line)
                }
            })
            .enumerate()
            .map(|(idx, s)| {
                let words: std::collections::HashSet<String> = s
                    .to_ascii_lowercase()
                    .split(|c: char| !c.is_alphanumeric())
                    .filter(|w| w.len() >= 2)
                    .map(str::to_owned)
                    .collect();
                let hits = topic_terms
                    .iter()
                    .filter(|term| words.contains(term.as_str()))
                    .count();
                (idx, hits, s)
            })
            .collect();
        if candidates.iter().any(|(_, hits, _)| *hits > 0) {
            candidates.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        }
        let points: Vec<String> = candidates
            .into_iter()
            .take(5)
            .map(|(_, _, s)| {
                let clipped: String = s.chars().take(170).collect();
                format!("{} [{}]", clipped.trim_end(), c.label)
            })
            .collect();
        let bullets = if points.is_empty() {
            vec![format!("See {} [{}]", c.title, c.label)]
        } else {
            points
        };
        slides.push(Slide {
            title: format!("{} · {}", c.title, c.location),
            bullets,
        });
    }

    const CITATIONS_PER_SLIDE: usize = 8;
    let source_pages = citations.len().div_ceil(CITATIONS_PER_SLIDE).max(1);
    for (page, chunk) in citations.chunks(CITATIONS_PER_SLIDE).enumerate() {
        let title = if source_pages == 1 {
            "Sources & Citations".into()
        } else {
            format!("Sources & Citations ({}/{source_pages})", page + 1)
        };
        slides.push(Slide {
            title,
            bullets: chunk
                .iter()
                .map(|c| format!("[{}] {} — {}", c.label, c.title, c.location))
                .collect(),
        });
    }

    let plain_text = {
        let mut out = format!("{topic}\n{subtitle}\n\n");
        for s in &slides {
            out.push_str(&format!("{}\n", s.title));
            for b in &s.bullets {
                out.push_str(&format!("• {b}\n"));
            }
            out.push('\n');
        }
        out
    };

    let bytes = match format {
        "txt" => plain_text.as_bytes().to_vec(),
        "docx" => docx_structured(topic, &subtitle, &slides)?,
        "pptx" => pptx(topic, &subtitle, &slides)?,
        _ => unreachable!(),
    };

    let preview: String = plain_text.chars().take(360).collect();
    Ok(BuiltOutput {
        title: topic.to_owned(),
        format: format.to_owned(),
        slide_count: slides.len() + 1,
        preview,
        citations,
        bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pptx_has_required_theme_styles_and_valid_empty_text_body() {
        let bytes = pptx("Fish & chips <today>\u{1}", "Summary", &[Slide {
            title: "Empty slide".into(),
            bullets: vec![],
        }]).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(&bytes)).unwrap();
        let mut xml = |path: &str| {
            use std::io::Read;
            let mut output = String::new();
            zip.by_name(path).unwrap().read_to_string(&mut output).unwrap();
            output
        };
        let theme = xml("ppt/theme/theme1.xml");
        for (list, entry) in [("fillStyleLst", "<a:solidFill>"), ("lnStyleLst", "<a:ln "), ("effectStyleLst", "<a:effectStyle>"), ("bgFillStyleLst", "<a:solidFill>")] {
            let contents = theme.split_once(&format!("<a:{list}>")).unwrap().1;
            assert_eq!(contents.split_once(&format!("</a:{list}>")).unwrap().0.matches(entry).count(), 3);
        }
        assert!(xml("ppt/slides/slide1.xml").contains("Fish &amp; chips &lt;today&gt;"));
        assert!(!xml("ppt/slides/slide1.xml").contains('\u{1}'));
        assert!(xml("ppt/slides/slide2.xml").contains("<a:lstStyle/><a:p/></p:txBody>"));
        if let Some(path) = std::env::var_os("POCKET_BOT_PPTX_FIXTURE") {
            std::fs::write(path, bytes).unwrap();
        }
    }

    #[test]
    fn broad_ask_and_create_cover_pdf_and_powerpoint() {
        use lopdf::{dictionary, Document, Object, Stream};
        let mut pdf = Document::with_version("1.5");
        let pages = pdf.new_object_id();
        let font = pdf.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding" });
        let resources = pdf.add_object(dictionary! { "Font" => dictionary! { "F1" => font } });
        let mut stream = Stream::new(dictionary! {}, b"BT /F1 12 Tf 20 50 Td (Recycled aluminum is lightweight and durable. Recycled aluminum is lightweight and durable.) Tj ET".to_vec());
        stream.compress().unwrap();
        assert!(stream.dict.has(b"Filter"));
        let content = pdf.add_object(stream);
        let page = pdf.add_object(dictionary! { "Type" => "Page", "Parent" => pages, "Contents" => content });
        pdf.objects.insert(pages, Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => vec![page.into()], "Count" => 1, "Resources" => resources, "MediaBox" => vec![0.into(), 0.into(), 300.into(), 300.into()] }));
        let catalog = pdf.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages });
        pdf.trailer.set("Root", catalog);
        let mut pdf_bytes = Vec::new();
        pdf.save_to(&mut pdf_bytes).unwrap();
        let (pdf_chunks, fallback) = crate::source::parse_pdf_or_metadata("materials.pdf", &pdf_bytes).unwrap();
        assert!(fallback.is_none());
        assert!(pdf_chunks[0].text.contains("Recycled aluminum"));
        let pptx_bytes = pptx("Energy", "", &[Slide { title: "Solar plans".into(), bullets: vec!["Rooftop solar powers the workshop.".into()] }]).unwrap();
        let deck_chunks = crate::source::parse("pptx", &pptx_bytes).unwrap();
        let brain = Brain { root: "unavailable".into(), runtimes: "unavailable".into() };
        let mut library = Library::open(std::path::Path::new(":memory:")).unwrap();
        library.add(&brain, "materials.pdf", None, &pdf_bytes, &pdf_chunks).unwrap();
        library.add(&brain, "energy.pptx", None, &pptx_bytes, &deck_chunks).unwrap();
        for prompt in ["What files do I have and what are they about?", "tell me", "summarize", "Who invented basketball?"] {
            let answer = library.ask(&brain, prompt).unwrap();
            assert!(answer.text.starts_with("You have 2 files"), "{}", answer.text);
            assert!(answer.text.contains("materials.pdf") && answer.text.contains("energy.pptx"));
            assert_eq!(answer.citations.len(), 2);
        }
        assert!(library.ask(&brain, "Is recycled aluminum durable?").unwrap().text.contains("lightweight"));
        for format in ["pptx", "docx", "txt"] {
            let output = build_output(&library, &brain, "Write me a summary of the files", format).unwrap();
            assert_eq!(output.citations.len(), 2);
            let output_text = if format == "txt" {
                String::from_utf8(output.bytes).unwrap()
            } else {
                crate::document::extract(format, &output.bytes).unwrap().into_iter().map(|(_, text)| text).collect::<Vec<_>>().join("\n")
            };
            assert!(output_text.contains("Recycled aluminum") && output_text.contains("Rooftop solar"), "{output_text}");
        }
    }

    #[test]
    fn ask_and_create_present_csv_rows_and_hide_markdown_headings() {
        let brain = Brain { root: "unavailable".into(), runtimes: "unavailable".into() };
        let mut library = Library::open(std::path::Path::new(":memory:")).unwrap();
        let data = b"Country,Annual growth,Note\nBrazil,2.1%,\"Strong, steady\"\nChile,1.7%,Stable\n";
        let chunks = crate::source::parse("csv", data).unwrap();
        library.add(&brain, "growth.csv", None, data, &chunks).unwrap();
        let answer = library.ask(&brain, "What was Brazil's annual growth?").unwrap();
        assert!(answer.text.contains("Country: Brazil · Annual growth: 2.1% · Note: Strong, steady"), "{}", answer.text);
        assert!(!answer.text.contains("Chile"));
        assert!(!answer.citations[0].excerpt.contains("Country,Annual growth,Note"));
        let notes = b"## Annual growth outlook\nBrazil was the focus.";
        library.add(&brain, "notes.md", None, notes, &crate::source::parse("md", notes).unwrap()).unwrap();
        for format in ["pptx", "docx", "txt"] {
            let output = build_output(&library, &brain, "## Brazil annual growth", format).unwrap();
            let contents = if format == "txt" {
                String::from_utf8(output.bytes).unwrap()
            } else {
                crate::document::extract(format, &output.bytes).unwrap().into_iter()
                    .map(|(_, text)| text).collect::<Vec<_>>().join("\n")
            };
            assert!(!contents.contains("##"), "{contents}");
            assert!(!output.preview.contains("##"), "{}", output.preview);
            assert!(contents.contains("Country: Brazil · Annual growth: 2.1%"), "{contents}");
            assert!(output.preview.contains("Country: Brazil · Annual growth: 2.1%"), "{}", output.preview);
        }
    }

    #[test]
    fn recognizes_labels_above_underscore_blanks() {
        assert_eq!(
            document_fields(
                "Application\nName\n\n________\nEmail:\n____ ___\n___\nWhich class?\nNotes ____"
            )
            .unwrap(),
            ["Name", "Email:", "Which class?", "Notes"]
        );
    }

    #[test]
    fn keeps_the_start_of_a_question_wrapped_onto_a_second_line() {
        assert_eq!(
            document_fields("Instructions.\nWhat did you learn\nin class today?\n___\nName:")
                .unwrap(),
            ["What did you learn in class today?", "Name:"]
        );
    }

    #[test]
    fn exports_text_as_an_office_document_and_keeps_special_characters() {
        let bytes = docx("Tom & Ana <3\nSecond line").unwrap();
        let sections = crate::document::extract("docx", &bytes).unwrap();
        assert_eq!(sections[0].1, "Tom & Ana <3\nSecond line\n");
        assert_eq!(
            fields("Name: ____\n\nWhat do you do?").unwrap(),
            ["Name:", "What do you do?"]
        );
    }

    #[test]
    fn exports_valid_pptx_readable_back_by_document_extractor() {
        let slides = vec![
            Slide {
                title: "Key Findings".into(),
                bullets: vec![
                    "Brazil GDP grew 2.29% in 2025 [1]".into(),
                    "Portugal GDP grew 1.86% in 2025 [2]".into(),
                ],
            },
            Slide {
                title: "Sources".into(),
                bullets: vec!["[1] World Bank WDI".into()],
            },
        ];
        let bytes = pptx("Like Polling Brief", "Generated by Pocket Bot", &slides).unwrap();
        let extracted = crate::document::extract("pptx", &bytes).unwrap();
        assert_eq!(extracted.len(), 3);
        assert!(extracted[0].1.contains("Like Polling Brief"));
        assert!(extracted[1].1.contains("Brazil GDP grew 2.29%"));
    }

    #[test]
    fn accepts_pasted_forms_longer_than_a_draft_topic() {
        let text = (0..18)
            .map(|i| format!("{i}: {}", "é".repeat(100)))
            .collect::<Vec<_>>()
            .join("\n");
        assert_eq!(fields(&text).unwrap().len(), 18);
        assert!(fields(&"é".repeat(16_001)).is_err());
    }

    #[test]
    fn counts_characters_in_draft_topics() {
        let topic = "🌟".repeat(1600);
        assert_eq!(draft_topic(&format!(" {topic} ")).unwrap(), topic);
        assert!(draft_topic(&format!("{topic}🌟")).is_err());
    }

    #[test]
    fn preserves_decimal_figures_in_generated_bullets() {
        let mut library = Library::open(std::path::Path::new(":memory:")).unwrap();
        let brain = Brain {
            root: "unavailable".into(),
            runtimes: "unavailable".into(),
        };
        let body = b"Brazil GDP grew 2.29% in 2025. Target margin is 14.5% in Q4.";
        let chunks = crate::source::parse("txt", body).unwrap();
        library.add(&brain, "macro.txt", None, body, &chunks).unwrap();
        let out = build_output(&library, &brain, "Brazil Macro", "txt").unwrap();
        let text = String::from_utf8(out.bytes).unwrap();
        assert!(text.contains("Brazil GDP grew 2.29% in 2025."), "{text}");
        assert!(text.contains("Target margin is 14.5% in Q4."), "{text}");
    }
}
