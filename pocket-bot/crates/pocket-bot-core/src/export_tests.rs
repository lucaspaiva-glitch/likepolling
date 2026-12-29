use std::{
    fs,
    io::{Cursor, Read, Write},
    path::Path,
};

use calamine::{Data, Reader, Xlsx, open_workbook_from_rs};
use image::{GenericImageView, Rgba, RgbaImage};
use zip::ZipArchive;

use crate::{
    assets_prep,
    brand_book::BrandFact,
    brand_fix, deliverables,
    export::{ExportError, Output, Style},
    jobs::{Step, TRASH_DIR, UndoLog},
    money_cleaner,
};

fn memory() -> Vec<BrandFact> {
    [
        ("color", "#123456"),
        ("font", "Georgia"),
        ("tone", "friendly"),
        ("asset", "Sun logo"),
        ("banned", "guaranteed results"),
    ]
    .into_iter()
    .map(|(kind, value)| BrandFact {
        kind: kind.into(),
        value: value.into(),
    })
    .collect()
}

fn entry(path: &Path, name: &str) -> String {
    let mut archive = ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
    let mut content = String::new();
    archive
        .by_name(name)
        .unwrap()
        .read_to_string(&mut content)
        .unwrap();
    content
}

fn bytes(output: &Output, filename: &str) -> Vec<u8> {
    output
        .steps
        .iter()
        .find_map(|step| match step {
            Step::CreateBytes { to, contents } if to.ends_with(filename) => Some(contents.clone()),
            Step::Create { to, contents } if to.ends_with(filename) => {
                Some(contents.as_bytes().to_vec())
            }
            _ => None,
        })
        .unwrap()
}

#[test]
fn finished_pack_and_asset_pack_are_real_files_and_undo_keeps_original_hashes() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let draft = root.join("launch.txt");
    let photo = root.join("summer-lights.png");
    fs::write(
        &draft,
        "Summer lights\nGUARANTEED RESULTS\nBeautiful scenes from Lisboa.",
    )
    .unwrap();
    RgbaImage::from_pixel(72, 48, Rgba([210, 95, 15, 255]))
        .save(&photo)
        .unwrap();
    let files = [draft, photo];
    let digest = |path| blake3::hash(&fs::read(path).unwrap());
    let hashes = files.iter().map(digest).collect::<Vec<_>>();
    let log = UndoLog::open(&root.join("undo.sqlite")).unwrap();

    let pack = deliverables::prepare(&files, root, &memory()).unwrap();
    let job = log.run(root, &pack.steps).unwrap();
    let get = |ext: &str| pack.folder.join(format!("pocket-bot.{ext}"));
    assert_eq!(log.output_folder(job).unwrap(), pack.folder);
    let mut workbook: Xlsx<_> = calamine::open_workbook(get("xlsx")).unwrap();
    let sheet = workbook.worksheet_range_at(0).unwrap().unwrap();
    assert!(
        sheet
            .cells()
            .any(|(_, _, data)| data == &Data::String("Summer lights".into()))
    );
    assert!(entry(&get("xlsx"), "xl/styles.xml").contains("123456"));
    let pdf = fs::read(get("pdf")).unwrap();
    assert!(pdf.starts_with(b"%PDF-"));
    assert!(String::from_utf8_lossy(&pdf).trim_end().ends_with("%%EOF"));
    let parsed = lopdf::Document::load_mem(&pdf).unwrap();
    let text = parsed.extract_text(&[1]).unwrap();
    assert!(text.contains("Summer lights"));
    assert!(!text.to_lowercase().contains("guaranteed results"));
    for (ext, part) in [
        ("docx", "word/document.xml"),
        ("pptx", "ppt/slides/slide1.xml"),
    ] {
        let text = entry(&get(ext), part);
        assert!(
            text.contains("Summer lights") && text.contains("Georgia") && text.contains("123456")
        );
        assert!(!text.contains("GUARANTEED RESULTS"));
    }
    assert!(entry(&get("pptx"), "ppt/presentation.xml").contains("p:sldId"));
    assert_eq!(image::open(get("png")).unwrap().dimensions(), (1080, 1080));
    assert_eq!(log.undo(job).unwrap(), 5);
    assert!(!pack.folder.exists());
    assert_eq!(
        fs::read(
            root.join(TRASH_DIR)
                .join(job.to_string())
                .join("deliverables/pocket-bot.pdf")
        )
        .unwrap(),
        pdf
    );

    let pack = assets_prep::prepare(&files, root, &memory()).unwrap();
    let job = log.run(root, &pack.steps).unwrap();
    for (name, dimensions) in [
        ("youtube", (1280, 720)),
        ("shorts-tiktok", (1080, 1920)),
        ("instagram-gumroad", (1080, 1080)),
    ] {
        for ext in ["png", "webp"] {
            let bytes = fs::read(pack.folder.join(format!("01-{name}.{ext}"))).unwrap();
            assert_eq!(
                image::load_from_memory(&bytes).unwrap().dimensions(),
                dimensions
            );
        }
    }
    let avatar = image::open(pack.folder.join("01-avatar.png"))
        .unwrap()
        .into_rgba8();
    assert_eq!(avatar.dimensions(), (512, 512));
    assert_eq!(avatar.get_pixel(0, 0)[3], 0);
    assert_eq!(avatar.get_pixel(256, 256)[3], 255);
    assert!(
        fs::read_to_string(pack.folder.join("caption-and-hooks.txt"))
            .unwrap()
            .contains("A little closer: summer lights")
    );
    assert_eq!(log.undo(job).unwrap(), 8);
    assert!(!pack.folder.exists());
    assert_eq!(files.iter().map(digest).collect::<Vec<_>>(), hashes);
}

#[test]
fn renders_monthly_totals_and_flags_from_csv_xlsx_and_pdf_without_mixing_currencies() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let csv = root.join("bank.csv");
    fs::write(
        &csv,
        concat!(
            "Date,Description,Amount,Currency,Category,Reference\n",
            "2026-11-03,Sale,200.00,EUR,Business,s1\n",
            "2026-11-05,Ads,-10.00,EUR,Business,a1\n",
            "2026-11-05,Ads,-10.00,EUR,Business,a1\n",
            "2026-11-05,Ads,-10.00,EUR,Business,a2\n",
            "2026-11-08,=rent,-100.00,EUR,Personal,p1\n",
        ),
    )
    .unwrap();
    let xlsx = root.join("stripe.xlsx");
    let mut book = rust_xlsxwriter::Workbook::new();
    let sheet = book.add_worksheet();
    sheet
        .write_row(
            0,
            0,
            [
                "Created UTC",
                "Description",
                "Amount",
                "Currency",
                "Charge ID",
                "Fee",
            ],
        )
        .unwrap();
    sheet
        .write_row(
            1,
            0,
            [
                "2026-11-03 09:00:00",
                "Sale",
                "100.00",
                "USD",
                "st1",
                "5.00",
            ],
        )
        .unwrap();
    book.save(&xlsx).unwrap();
    let pdf = root.join("statement.pdf");
    fs::write(
        &pdf,
        deliverables::pdf(
            &Style::new(&[]),
            "Statement",
            &["2026-11-03 Coffee -10.50 EUR".into()],
            40,
        )
        .unwrap(),
    )
    .unwrap();
    let output = money_cleaner::prepare(&[csv, xlsx, pdf], root, &[]).unwrap();
    let mut book: Xlsx<_> =
        open_workbook_from_rs(Cursor::new(bytes(&output, "monthly.xlsx"))).unwrap();
    let sheet = book.worksheet_range("Monthly").unwrap();
    assert_eq!(sheet.get_value((1, 1)), Some(&Data::String("EUR".into())));
    for (col, value) in [(3, 200.0), (4, 20.0), (5, 180.0), (6, 0.9), (7, 20.0)] {
        assert_eq!(sheet.get_value((1, col)), Some(&Data::Float(value)));
    }
    assert_eq!(
        sheet.get_value((2, 2)),
        Some(&Data::String("Personal".into()))
    );
    assert_eq!(
        sheet.get_value((3, 2)),
        Some(&Data::String("Review".into()))
    );
    assert_eq!(sheet.get_value((4, 1)), Some(&Data::String("USD".into())));
    assert_eq!(sheet.get_value((4, 4)), Some(&Data::Float(5.0)));
    let csv = String::from_utf8(bytes(&output, "tax.csv")).unwrap();
    assert!(csv.contains("1 duplicate(s) removed"));
    assert_eq!(csv.matches("Possible duplicate charge").count(), 2);
    assert!(csv.contains("'=rent,EUR,-100.00,Personal,p1,Unusually large charge"));
    let pdf = lopdf::Document::load_mem(&bytes(&output, "summary.pdf")).unwrap();
    assert_eq!(pdf.get_pages().len(), 1);
}

#[test]
fn asset_prep_saves_the_same_localized_captions_it_previews() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let photo = root.join("luz-do-sol.png");
    RgbaImage::from_pixel(2, 2, Rgba([0, 0, 0, 255]))
        .save(&photo)
        .unwrap();
    let output = assets_prep::prepare_localized(&[photo], root, &memory(), "pt-PT").unwrap();
    assert_eq!(
        output.copy,
        "Mais de perto: luz do sol.\nVem conhecer luz do sol.\nVê luz do sol com outros olhos."
    );
    assert_eq!(
        bytes(&output, "caption-and-hooks.txt"),
        output.copy.as_bytes()
    );
    assert!(matches!(
        assets_prep::prepare_localized(&[], root, &[], "pt-BR"),
        Err(ExportError::Empty)
    ));
}

#[test]
fn brand_fix_preserves_office_runs_and_structured_draft_formats() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let word = root.join("launch.docx");
    docx_rs::Docx::new()
        .add_paragraph(
            docx_rs::Paragraph::new()
                .add_run(docx_rs::Run::new().add_text("Sun logo. GUARANTEED ").bold())
                .add_run(docx_rs::Run::new().add_text("RESULTS in 10 days.")),
        )
        .build()
        .pack(fs::File::create(&word).unwrap())
        .unwrap();
    let json = root.join("ad.json");
    fs::write(
        &json,
        r#"{"headline":"Guaranteed results & more", "length":32}"#,
    )
    .unwrap();
    let output = brand_fix::prepare(&[word, json], root, &memory()).unwrap();
    let job = UndoLog::open(&root.join("undo.sqlite"))
        .unwrap()
        .run(root, &output.steps)
        .unwrap();
    assert!(job > 0);
    let doc = entry(
        &output.folder.join("launch-brand-safe.docx"),
        "word/document.xml",
    );
    assert!(doc.contains("Sun logo.") && doc.contains("in 10 days.") && doc.contains("<w:b"));
    assert!(!doc.contains("GUARANTEED") && !doc.contains("RESULTS"));
    let json: serde_json::Value =
        serde_json::from_slice(&bytes(&output, "ad-brand-safe.json")).unwrap();
    assert_eq!(json["length"], 32);
    assert_eq!(json["headline"], " & more");
    let report = String::from_utf8(bytes(&output, "launch-brand-safe-diff.md")).unwrap();
    assert!(report.contains("Removed “GUARANTEED RESULTS” (1)"));
    assert!(report.contains("reference found"));
}

#[test]
fn brand_fix_drops_orphaned_leading_punctuation_without_reformatting_drafts() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let plain = root.join("hours.txt");
    fs::write(
        &plain,
        "... Keep this line.\r\n  Guaranteed results. Open on Friday!\r\nGuaranteed results.\r\nGuaranteed results .5 is the rate.\r\nHours (guaranteed results) vary.",
    )
    .unwrap();
    let word = root.join("office-hours.docx");
    docx_rs::Docx::new()
        .add_paragraph(
            docx_rs::Paragraph::new()
                .add_run(docx_rs::Run::new().add_text("Guaranteed ").bold())
                .add_run(docx_rs::Run::new().add_text("results"))
                .add_run(docx_rs::Run::new().add_text(". Open on Friday!").italic()),
        )
        .build()
        .pack(fs::File::create(&word).unwrap())
        .unwrap();
    let output = brand_fix::prepare(&[plain, word], root, &memory()).unwrap();
    assert_eq!(
        bytes(&output, "hours-brand-safe.txt"),
        b"... Keep this line.\r\n  Open on Friday!\r\n\r\n .5 is the rate.\r\nHours () vary."
    );
    UndoLog::open(&root.join("undo.sqlite"))
        .unwrap()
        .run(root, &output.steps)
        .unwrap();
    let doc = entry(
        &output.folder.join("office-hours-brand-safe.docx"),
        "word/document.xml",
    );
    assert!(doc.contains(">Open on Friday!</w:t>"));
    assert!(doc.contains("<w:i"));
    assert!(!doc.contains("Guaranteed") && !doc.contains(">. Open"));
}

#[test]
fn statement_import_keeps_distinct_times_and_reads_credit_dates_spend_and_numeric_cells() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let bank = root.join("bank.csv");
    fs::write(
        &bank,
        concat!(
            "Date,Description,Debit,Credit,Currency,Category,Type\n",
            "05/11/2026 10:01:00,Ads,10,,EUR,Business,Debit\n",
            "05/11/2026 10:01:00,Ads,10,,EUR,Business,Debit\n",
            "05/11/2026 10:02:00,Ads,10,,EUR,Business,Debit\n",
            "20/11/2026,Refund,,7,EUR,Business,Refund\n",
        ),
    )
    .unwrap();
    let ads = root.join("ads.csv");
    fs::write(
        &ads,
        "Date,Campaign Name,Amount Spent (USD)\n2026-11-05,Search,17.50\n",
    )
    .unwrap();
    let sales = root.join("sales.xlsx");
    let mut workbook = rust_xlsxwriter::Workbook::new();
    let sheet = workbook.add_worksheet();
    sheet
        .write_row(
            0,
            0,
            [
                "Date",
                "Description",
                "Amount",
                "Currency",
                "Category",
                "Fee",
            ],
        )
        .unwrap();
    sheet.write_row(1, 0, ["2026-11-06", "Sale"]).unwrap();
    sheet.write_number(1, 2, 1.234).unwrap();
    sheet.write_row(1, 3, ["USD", "Business"]).unwrap();
    sheet.write_number(1, 5, 0.125).unwrap();
    workbook.save(&sales).unwrap();
    let output = money_cleaner::prepare(&[bank, ads, sales], root, &[]).unwrap();
    let tax = String::from_utf8(bytes(&output, "tax.csv")).unwrap();
    assert_eq!(tax.matches("2026-11-05,Ads,EUR,-10.00").count(), 2);
    assert_eq!(tax.matches("1 duplicate(s) removed").count(), 1);
    assert!(tax.contains("2026-11-20,Refund,EUR,7.00,Business"));
    assert!(tax.contains("Search,USD,-17.50,Business"));
    assert!(tax.contains("Sale,USD,1.23,Business"));
    assert!(tax.contains("Sale / fee,USD,-0.13,Business"));
}

#[test]
fn brand_fix_neutralizes_csv_cells_and_reviews_both_office_soft_breaks() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let csv = root.join("draft.csv");
    let cells = [
        "Guaranteed results=1",
        "+1",
        "-1",
        "@name",
        "\ttext",
        "\rtext",
        "Safe",
    ];
    let mut writer = csv::Writer::from_path(&csv).unwrap();
    writer.write_record(cells).unwrap();
    writer.flush().unwrap();
    let mut inputs = vec![csv];
    for (ext, part, prefix) in [
        ("docx", "word/document.xml", "w"),
        ("pptx", "ppt/slides/slide1.xml", "a"),
    ] {
        let path = root.join(format!("draft-{ext}.{ext}"));
        let mut writer = zip::ZipWriter::new(fs::File::create(&path).unwrap());
        writer
            .start_file(part, zip::write::SimpleFileOptions::default())
            .unwrap();
        write!(writer, "<{prefix}:p><{prefix}:r><{prefix}:t>GUARANTEED</{prefix}:t></{prefix}:r><{prefix}:br/><{prefix}:r><{prefix}:t>RESULTS stay safe.</{prefix}:t></{prefix}:r></{prefix}:p>").unwrap();
        write!(writer, "<{prefix}:p><{prefix}:r><{prefix}:t>Guaranteed results</{prefix}:t></{prefix}:r><{prefix}:br/><{prefix}:r><{prefix}:t>... Open on Friday.</{prefix}:t></{prefix}:r></{prefix}:p>").unwrap();
        if ext == "pptx" {
            writer
                .start_file(
                    "ppt/presentation.xml",
                    zip::write::SimpleFileOptions::default(),
                )
                .unwrap();
            writer.write_all(b"<p:presentation/>").unwrap();
        }
        writer.finish().unwrap();
        inputs.push(path);
    }
    let output = brand_fix::prepare(&inputs, root, &memory()).unwrap();
    let clean = bytes(&output, "draft-brand-safe.csv");
    let mut reader = csv::ReaderBuilder::new()
        .has_headers(false)
        .from_reader(&*clean);
    let cells = reader.records().next().unwrap().unwrap();
    assert!(
        cells
            .iter()
            .eq(["'=1", "'+1", "'-1", "'@name", "'\ttext", "'\rtext", "Safe"])
    );
    for (ext, part, prefix) in [
        ("docx", "word/document.xml", "w"),
        ("pptx", "ppt/slides/slide1.xml", "a"),
    ] {
        let out = bytes(&output, &format!("draft-{ext}-brand-safe.{ext}"));
        let mut zip = ZipArchive::new(Cursor::new(out)).unwrap();
        let mut xml = String::new();
        zip.by_name(part).unwrap().read_to_string(&mut xml).unwrap();
        assert!(!xml.contains("GUARANTEED") && !xml.contains("RESULTS"));
        assert!(xml.contains("stay safe.") && xml.contains(&format!("<{prefix}:br/>")));
        assert!(xml.contains(&format!("<{prefix}:br/><{prefix}:r><{prefix}:t>... Open on Friday.")));
        assert!(!xml.contains("Guaranteed results"));
    }
}

#[test]
fn unsupported_empty_and_malformed_inputs_do_not_write_outputs() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    for prepare in [
        deliverables::prepare,
        assets_prep::prepare,
        money_cleaner::prepare,
        brand_fix::prepare,
    ] {
        assert!(matches!(prepare(&[], root, &[]), Err(ExportError::Empty)));
    }
    for (name, prepare) in [
        (
            "bad.docx",
            deliverables::prepare as fn(&[std::path::PathBuf], &Path, &[BrandFact]) -> _,
        ),
        ("bad.png", assets_prep::prepare),
        ("bad.csv", money_cleaner::prepare),
        ("bad.json", brand_fix::prepare),
    ] {
        let path = root.join(name);
        fs::write(&path, b"not the declared format").unwrap();
        assert!(matches!(
            prepare(&[path], root, &[]),
            Err(ExportError::Invalid)
        ));
    }
    assert_eq!(fs::read_dir(root).unwrap().count(), 4);
}
