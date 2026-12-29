use std::{
    io::Cursor,
    path::{Path, PathBuf},
};

use fast_image_resize::{ResizeOptions, Resizer};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, RgbaImage};

use crate::brand_fix::ClaimFilter;
pub use crate::export::{ExportError, Output};
use crate::{
    brand_book::BrandFact,
    export::{self, facts},
};

const SIZES: [(&str, u32, u32); 3] = [
    ("youtube", 1280, 720),
    ("shorts-tiktok", 1080, 1920),
    ("instagram-gumroad", 1080, 1080),
];

pub fn supports(path: &Path) -> bool {
    matches!(
        export::extension(path).as_str(),
        "png" | "jpg" | "jpeg" | "webp"
    )
}

pub(crate) fn decode(path: &Path) -> Result<RgbaImage, ExportError> {
    let mut reader = ImageReader::new(Cursor::new(export::read(path)?))
        .with_guessed_format()
        .map_err(|_| ExportError::Invalid)?;
    if !matches!(
        reader.format(),
        Some(ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP)
    ) {
        return Err(ExportError::Invalid);
    }
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(10_000);
    limits.max_image_height = Some(10_000);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| ExportError::Invalid)?;
    let orientation = decoder.orientation().map_err(|_| ExportError::Invalid)?;
    let mut image = DynamicImage::from_decoder(decoder).map_err(|_| ExportError::Invalid)?;
    image.apply_orientation(orientation);
    Ok(image.into_rgba8())
}

pub(crate) fn crop(source: &RgbaImage, width: u32, height: u32) -> Result<RgbaImage, ExportError> {
    let mut target = RgbaImage::new(width, height);
    Resizer::new()
        .resize(
            source,
            &mut target,
            &ResizeOptions::new().fit_into_destination(None),
        )
        .map_err(|_| ExportError::Write)?;
    Ok(target)
}

fn encode(image: RgbaImage, format: ImageFormat) -> Result<Vec<u8>, ExportError> {
    let mut out = Cursor::new(vec![]);
    DynamicImage::ImageRgba8(image)
        .write_to(&mut out, format)
        .map_err(|_| ExportError::Write)?;
    Ok(out.into_inner())
}

fn avatar(source: &RgbaImage) -> Result<RgbaImage, ExportError> {
    let mut target = crop(source, 512, 512)?;
    for (x, y, pixel) in target.enumerate_pixels_mut() {
        let distance = (f64::from(x) - 255.5).hypot(f64::from(y) - 255.5);
        let coverage = (256.0 - distance).clamp(0.0, 1.0);
        if coverage == 0.0 {
            pixel.0 = [0; 4];
        } else {
            pixel[3] = (f64::from(pixel[3]) * coverage).round() as u8;
        }
    }
    Ok(target)
}

pub fn prepare(
    files: &[PathBuf],
    root: &Path,
    memory: &[BrandFact],
) -> Result<Output, ExportError> {
    prepare_localized(files, root, memory, "en-US")
}

pub fn prepare_localized(
    files: &[PathBuf],
    root: &Path,
    memory: &[BrandFact],
    locale: &str,
) -> Result<Output, ExportError> {
    let photos = files
        .iter()
        .filter(|path| supports(path))
        .collect::<Vec<_>>();
    if photos.is_empty() {
        return Err(ExportError::Empty);
    }
    if photos.len() > 20 {
        return Err(ExportError::TooLarge);
    }
    let mut result = Output::new(export::unused_directory(root, "ready")?);
    let filter = ClaimFilter::new(memory)?;
    let tone = facts(memory, "tone")
        .next_back()
        .unwrap_or_default()
        .to_lowercase();
    let casual = ["playful", "bold", "friendly"]
        .iter()
        .any(|style| tone.contains(style));
    for (i, photo) in photos.into_iter().enumerate() {
        let source = decode(photo)?;
        let prefix = format!("{:02}", i + 1);
        for (platform, width, height) in SIZES {
            let target = crop(&source, width, height)?;
            result.bytes(
                &format!("{prefix}-{platform}.png"),
                encode(target.clone(), ImageFormat::Png)?,
            );
            result.bytes(
                &format!("{prefix}-{platform}.webp"),
                encode(target, ImageFormat::WebP)?,
            );
        }
        result.bytes(
            &format!("{prefix}-avatar.png"),
            encode(avatar(&source)?, ImageFormat::Png)?,
        );
        let subject = photo
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .replace(['-', '_'], " ");
        if i > 0 {
            result.copy.push_str("\n\n");
        }
        result
            .copy
            .push_str(&filter.cleaned(&captions(&subject, locale, casual)));
    }
    result.text("caption-and-hooks.txt", result.copy.clone());
    Ok(result)
}

fn captions(subject: &str, locale: &str, casual: bool) -> String {
    match (locale, casual) {
        ("pt-PT", true) => format!(
            "Mais de perto: {subject}.\nVem conhecer {subject}.\nVê {subject} com outros olhos."
        ),
        ("pt-PT", false) => format!(
            "Um olhar mais atento sobre {subject}.\nEm destaque: {subject}.\n{subject}, ao pormenor."
        ),
        ("pt" | "pt-BR", true) => format!(
            "De pertinho: {subject}.\nVenha conhecer {subject}.\nVeja {subject} com outros olhos."
        ),
        ("pt" | "pt-BR", false) => format!(
            "Um olhar mais de perto sobre {subject}.\nEm destaque: {subject}.\n{subject}, em detalhes."
        ),
        ("es" | "es-ES", true) => format!(
            "Un poco más de cerca: {subject}.\nDescubre {subject}.\nOtra forma de ver {subject}."
        ),
        ("es" | "es-ES", false) => format!(
            "Una mirada más cercana a {subject}.\nEn primer plano: {subject}.\n{subject}, al detalle."
        ),
        (_, true) => {
            format!("A little closer: {subject}.\nMeet {subject}.\nA new look at {subject}.")
        }
        (_, false) => {
            format!("A closer look at {subject}.\nIn focus: {subject}.\n{subject}, in detail.")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::captions;

    #[test]
    fn both_tones_use_the_active_caption_language() {
        for (locale, casual, neutral) in [
            ("en-US", "Meet sol.", "In focus: sol."),
            ("pt-PT", "Vem conhecer sol.", "sol, ao pormenor."),
            ("pt-BR", "Venha conhecer sol.", "sol, em detalhes."),
            ("es-ES", "Descubre sol.", "En primer plano: sol."),
            ("fr", "Meet sol.", "In focus: sol."),
        ] {
            for (tone, expected) in [(true, casual), (false, neutral)] {
                let lines = captions("sol", locale, tone);
                assert_eq!(lines.lines().count(), 3);
                assert!(lines.lines().any(|line| line == expected), "{lines}");
                if matches!(locale, "pt-PT" | "pt-BR" | "es-ES") {
                    assert!(
                        !lines.contains("A little closer")
                            && !lines.contains("A closer look")
                            && !lines.contains("Meet ")
                    );
                }
            }
        }
    }
}
