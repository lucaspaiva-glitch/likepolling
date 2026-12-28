use std::{
    io::{Cursor, Write},
    path::{Path, PathBuf},
};

use docx_rs::{Docx, Paragraph, Run, RunFonts};
use font8x8::{BASIC_FONTS, LATIN_FONTS, UnicodeFonts};
use printpdf::{
    BuiltinFont, Color, Mm, Op, PdfDocument, PdfFontHandle, PdfPage, PdfSaveOptions, Point, Pt,
    Rgb, TextItem,
};
use resvg::{tiny_skia, usvg};
use rust_xlsxwriter::Workbook;
use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

pub use crate::export::{ExportError, Output};
use crate::{
    assets_prep,
    brand_book::BrandFact,
    brand_fix::{self, ClaimFilter},
    export::{self, Style, facts, xml},
};

const TITLE: &str = "Pocket Bot";
const OFFICE: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG: &str = "http://schemas.openxmlformats.org/package/2006";
const P: &str = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A: &str = "http://schemas.openxmlformats.org/drawingml/2006/main";
const SP_TREE: &str =
    r#"<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>"#;

pub fn prepare(
    files: &[PathBuf],
    root: &Path,
    memory: &[BrandFact],
) -> Result<Output, ExportError> {
    if files.is_empty() {
        return Err(ExportError::Empty);
    }
    let style = Style::new(memory);
    let filter = ClaimFilter::new(memory)?;
    let mut sections = vec![];
    let mut total = 0;
    for path in files {
        let kind = export::extension(path);
        let contents = match kind.as_str() {
            "docx" | "pptx" => brand_fix::extract_office(path)?,
            "txt" | "md" | "markdown" | "json" | "csv" | "eml" => {
                String::from_utf8(export::read(path)?).map_err(|_| ExportError::Invalid)?
            }
            _ => String::new(),
        };
        let contents = filter.cleaned(&contents);
        total += contents.len();
        if total > 120_000 {
            return Err(ExportError::TooLarge);
        }
        sections.push((filter.cleaned(&export::name(path)), contents));
    }
    let mut lines = vec![];
    for (name, contents) in &sections {
        lines.push(name.clone());
        lines.extend(contents.lines().map(str::to_owned));
    }
    for kind in ["tone", "asset"] {
        lines.extend(facts(memory, kind).map(|value| filter.cleaned(value)));
    }
    let mut output = Output::new(export::unused_directory(root, "deliverables")?);
    output.bytes("pocket-bot.xlsx", spreadsheet(&style, &sections)?);
    output.bytes("pocket-bot.pdf", pdf(&style, TITLE, &lines, 40)?);
    output.bytes("pocket-bot.docx", document(&style, &lines)?);
    output.bytes("pocket-bot.pptx", slides(&style, &lines)?);
    let photo = files
        .iter()
        .find(|p| assets_prep::supports(p))
        .map(|p| assets_prep::decode(p))
        .transpose()?;
    let headline = sections
        .first()
        .and_then(|(name, body)| {
            body.lines()
                .find(|line| !line.trim().is_empty())
                .or(Some(name.as_str()))
        })
        .unwrap_or(TITLE);
    output.bytes("pocket-bot.png", poster(&style, headline, photo.as_ref())?);
    output.copy = lines.join("\n");
    Ok(output)
}

fn spreadsheet(style: &Style<'_>, sections: &[(String, String)]) -> Result<Vec<u8>, ExportError> {
    let mut book = Workbook::new();
    let sheet = book.add_worksheet();
    sheet
        .set_column_width(0, 36)
        .map_err(|_| ExportError::Write)?;
    sheet
        .set_column_width(1, 80)
        .map_err(|_| ExportError::Write)?;
    let heading = style.heading();
    let body = style.body().set_text_wrap();
    sheet
        .merge_range(0, 0, 0, 1, TITLE, &heading)
        .map_err(|_| ExportError::Write)?;
    sheet
        .set_freeze_panes(1, 0)
        .map_err(|_| ExportError::Write)?;
    let mut row = 1;
    for (name, text) in sections {
        sheet
            .write_string_with_format(row, 0, name, &body)
            .map_err(|_| ExportError::Write)?;
        for part in text.lines().flat_map(|line| wrap(line, 75)) {
            sheet
                .write_string_with_format(row, 1, part, &body)
                .map_err(|_| ExportError::Write)?;
            row += 1;
        }
        row += 1;
    }
    book.save_to_buffer().map_err(|_| ExportError::Write)
}

pub(crate) fn pdf(
    style: &Style<'_>,
    title: &str,
    lines: &[String],
    capacity: usize,
) -> Result<Vec<u8>, ExportError> {
    let [_, r, g, b] = style.accent.to_be_bytes();
    let color = Color::Rgb(Rgb {
        r: r as f32 / 255.0,
        g: g as f32 / 255.0,
        b: b as f32 / 255.0,
        icc_profile: None,
    });
    let font = match style.font.to_ascii_lowercase().as_str() {
        "times" | "times new roman" | "georgia" => BuiltinFont::TimesRoman,
        "courier" | "courier new" => BuiltinFont::Courier,
        _ => BuiltinFont::Helvetica,
    };
    let wrapped: Vec<_> = lines.iter().flat_map(|line| wrap(line, 82)).collect();
    let mut pages = vec![];
    for chunk in wrapped
        .chunks(capacity)
        .chain((wrapped.is_empty()).then_some(&[][..]))
    {
        let mut ops = vec![];
        let mut add = |s: &str, y, size, fill| {
            ops.extend([
                Op::StartTextSection,
                Op::SetTextCursor {
                    pos: Point::new(Mm(18.0), Mm(y)),
                },
                Op::SetFont {
                    font: PdfFontHandle::Builtin(font),
                    size: Pt(size),
                },
                Op::SetFillColor { col: fill },
                Op::ShowText {
                    items: vec![TextItem::Text(s.into())],
                },
                Op::EndTextSection,
            ])
        };
        add(title, 275.0, 24.0, color.clone());
        for (i, line) in chunk.iter().enumerate() {
            add(
                line,
                257.0 - (i as f32 * 6.0),
                10.0,
                Color::Rgb(Rgb {
                    r: 0.1,
                    g: 0.13,
                    b: 0.17,
                    icc_profile: None,
                }),
            );
        }
        pages.push(PdfPage::new(Mm(210.0), Mm(297.0), ops));
    }
    let bytes = PdfDocument::new(title)
        .with_pages(pages)
        .save(&PdfSaveOptions::default(), &mut vec![]);
    if bytes.starts_with(b"%PDF-") {
        Ok(bytes)
    } else {
        Err(ExportError::Write)
    }
}

fn wrap(value: &str, width: usize) -> Vec<String> {
    let mut out = vec![];
    let mut line = String::new();
    for word in value.split_whitespace() {
        if !line.is_empty() && line.chars().count() + word.chars().count() >= width {
            out.push(std::mem::take(&mut line));
        }
        if !line.is_empty() {
            line.push(' ');
        }
        for c in word.chars() {
            if line.chars().count() == width {
                out.push(std::mem::take(&mut line));
            }
            line.push(c);
        }
    }
    if !line.is_empty() || out.is_empty() {
        out.push(line);
    }
    out
}

fn document(style: &Style<'_>, lines: &[String]) -> Result<Vec<u8>, ExportError> {
    let fonts = RunFonts::new().ascii(style.font).hi_ansi(style.font);
    let mut doc = Docx::new().add_paragraph(
        Paragraph::new().add_run(
            Run::new()
                .add_text(TITLE)
                .fonts(fonts.clone())
                .size(52)
                .bold()
                .color(format!("{:06X}", style.accent)),
        ),
    );
    for line in lines {
        doc = doc.add_paragraph(
            Paragraph::new().add_run(Run::new().add_text(line).fonts(fonts.clone()).size(22)),
        );
    }
    let mut bytes = Cursor::new(vec![]);
    doc.build()
        .pack(&mut bytes)
        .map_err(|_| ExportError::Write)?;
    Ok(bytes.into_inner())
}

fn relationships(entries: &[(&str, String)]) -> String {
    let items = entries
        .iter()
        .enumerate()
        .map(|(i, (kind, path))| {
            format!(
                r#"<Relationship Id="rId{}" Type="{OFFICE}/{kind}" Target="{path}"/>"#,
                i + 1
            )
        })
        .collect::<String>();
    format!(r#"<Relationships xmlns="{PKG}/relationships">{items}</Relationships>"#)
}

fn slides(style: &Style<'_>, lines: &[String]) -> Result<Vec<u8>, ExportError> {
    let wrapped: Vec<_> = lines.iter().flat_map(|line| wrap(line, 76)).collect();
    let mut archive = ZipWriter::new(Cursor::new(vec![]));
    let mut part = |path: &str, body: &str| -> Result<(), ExportError> {
        archive
            .start_file(
                path,
                SimpleFileOptions::default().compression_method(CompressionMethod::Deflated),
            )
            .map_err(|_| ExportError::Write)?;
        archive
            .write_all(body.as_bytes())
            .map_err(|_| ExportError::Write)
    };
    let mut types = String::new();
    let mut include = |path: &str, kind: &str| {
        types.push_str(&format!(r#"<Override PartName="/{path}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.{kind}+xml"/>"#));
    };
    let mut rels = vec![("slideMaster", "slideMasters/slideMaster1.xml".into())];
    let mut ids = String::new();
    let clr = r#"accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2""#;
    part(
        "_rels/.rels",
        &relationships(&[("officeDocument", "ppt/presentation.xml".into())]),
    )?;
    include("ppt/presentation.xml", "presentation.main");
    include("ppt/slideMasters/slideMaster1.xml", "slideMaster");
    include("ppt/slideLayouts/slideLayout1.xml", "slideLayout");
    part(
        "ppt/slideMasters/slideMaster1.xml",
        &format!(
            r#"<p:sldMaster xmlns:p="{P}" xmlns:a="{A}" xmlns:r="{OFFICE}"><p:cSld><p:spTree>{SP_TREE}</p:spTree></p:cSld><p:clrMap {clr}/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>"#
        ),
    )?;
    part(
        "ppt/slideMasters/_rels/slideMaster1.xml.rels",
        &relationships(&[("slideLayout", "../slideLayouts/slideLayout1.xml".into())]),
    )?;
    part(
        "ppt/slideLayouts/slideLayout1.xml",
        &format!(
            r#"<p:sldLayout xmlns:p="{P}" xmlns:a="{A}" type="blank"><p:cSld name="Blank"><p:spTree>{SP_TREE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>"#
        ),
    )?;
    part(
        "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
        &relationships(&[("slideMaster", "../slideMasters/slideMaster1.xml".into())]),
    )?;
    for (i, chunk) in wrapped
        .chunks(10)
        .chain(wrapped.is_empty().then_some(&[][..]))
        .enumerate()
    {
        let n = i + 1;
        let rel = format!("slides/slide{n}.xml");
        let path = format!("ppt/{rel}");
        include(&path, "slide");
        rels.push(("slide", rel));
        ids.push_str(&format!(
            r#"<p:sldId id="{}" r:id="rId{}"/>"#,
            i + 256,
            n + 1
        ));
        let text = std::iter::once(TITLE).chain(chunk.iter().map(String::as_str)).enumerate().map(|(i, line)| {
            let (size, color, bold) = if i == 0 { (4200, style.accent, "1") } else { (2000, 0x182334, "0") };
            format!(r#"<a:p><a:r><a:rPr sz="{size}" b="{bold}"><a:solidFill><a:srgbClr val="{color:06X}"/></a:solidFill><a:latin typeface="{}"/></a:rPr><a:t>{}</a:t></a:r></a:p>"#, xml(style.font), xml(line))
        }).collect::<String>();
        part(
            &path,
            &format!(
                r#"<p:sld xmlns:p="{P}" xmlns:a="{A}"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="F5F7FA"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>{SP_TREE}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Content"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="686000" y="686000"/><a:ext cx="10800000" cy="5460000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>{text}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>"#
            ),
        )?;
        part(
            &format!("ppt/slides/_rels/slide{n}.xml.rels"),
            &relationships(&[("slideLayout", "../slideLayouts/slideLayout1.xml".into())]),
        )?;
    }
    part(
        "ppt/presentation.xml",
        &format!(
            r#"<p:presentation xmlns:p="{P}" xmlns:r="{OFFICE}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>{ids}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>"#
        ),
    )?;
    part("ppt/_rels/presentation.xml.rels", &relationships(&rels))?;
    part(
        "[Content_Types].xml",
        &format!(
            r#"<Types xmlns="{PKG}/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>{types}</Types>"#
        ),
    )?;
    Ok(archive
        .finish()
        .map_err(|_| ExportError::Write)?
        .into_inner())
}

fn poster(
    style: &Style<'_>,
    headline: &str,
    photo: Option<&image::RgbaImage>,
) -> Result<Vec<u8>, ExportError> {
    let mut glyphs = String::new();
    for (line_no, line) in wrap(headline, 29).iter().take(5).enumerate() {
        for (column, letter) in line.chars().enumerate() {
            if let Some(bitmap) = BASIC_FONTS
                .get(letter)
                .or_else(|| LATIN_FONTS.get(letter))
                .or_else(|| BASIC_FONTS.get('?'))
            {
                for (row, bits) in bitmap.iter().enumerate() {
                    for bit in 0..8 {
                        if bits & (1 << bit) != 0 {
                            let x = 64 + (column * 8 + bit) * 4;
                            let y = 115 + (line_no * 11 + row) * 4;
                            glyphs.push_str(&format!("M{x} {y}h4v4h-4z"));
                        }
                    }
                }
            }
        }
    }
    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><rect width="1080" height="1080" fill="#F5F7FA"/><rect width="1080" height="45" fill="#{:06X}"/><path d="{glyphs}" fill="#182334"/><rect x="64" y="390" width="952" height="625" rx="20" fill="#{:06X}"/></svg>"##,
        style.accent, style.accent
    );
    let tree = usvg::Tree::from_str(&svg, &usvg::Options::default(), &usvg::Resolvers::default())
        .map_err(|_| ExportError::Write)?;
    let mut canvas = tiny_skia::Pixmap::new(1080, 1080).ok_or(ExportError::Write)?;
    resvg::render(
        &tree,
        tiny_skia::Transform::identity(),
        &mut canvas.as_mut(),
    );
    if let Some(photo) = photo {
        let mut photo = assets_prep::crop(photo, 952, 625)?;
        for pixel in photo.pixels_mut() {
            for i in 0..3 {
                pixel[i] = ((u16::from(pixel[i]) * u16::from(pixel[3]) + 127) / 255) as u8;
            }
        }
        let photo = tiny_skia::Pixmap::from_vec(
            photo.into_raw(),
            tiny_skia::IntSize::from_wh(952, 625).ok_or(ExportError::Write)?,
        )
        .ok_or(ExportError::Write)?;
        canvas.draw_pixmap(
            64,
            390,
            photo.as_ref(),
            &tiny_skia::PixmapPaint::default(),
            tiny_skia::Transform::identity(),
            None,
        );
    }
    canvas.encode_png().map_err(|_| ExportError::Write)
}
