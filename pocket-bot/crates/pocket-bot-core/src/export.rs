use std::{
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
};

use crate::{brand_book::BrandFact, jobs::Step};
use thiserror::Error;

pub(crate) const INPUT_LIMIT: u64 = 32 * 1024 * 1024;

#[derive(Debug, Error)]
pub enum ExportError {
    #[error("No supported content was found.")]
    Empty,
    #[error("One or more files could not be read in a supported format.")]
    Invalid,
    #[error("The input is too large to process locally.")]
    TooLarge,
    #[error("Could not prepare the output files.")]
    Write,
}

#[derive(Debug)]
pub struct Output {
    pub steps: Vec<Step>,
    pub folder: PathBuf,
    pub copy: String,
}

impl Output {
    pub(crate) fn new(folder: PathBuf) -> Self {
        Self {
            folder,
            steps: vec![],
            copy: String::new(),
        }
    }

    pub(crate) fn bytes(&mut self, name: &str, contents: Vec<u8>) {
        self.steps.push(Step::CreateBytes {
            to: self.folder.join(name),
            contents,
        });
    }

    pub(crate) fn text(&mut self, name: &str, contents: String) {
        self.steps.push(Step::Create {
            to: self.folder.join(name),
            contents,
        });
    }
}

pub(crate) fn extension(path: &Path) -> String {
    path.extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase()
}

pub(crate) fn name(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

pub(crate) fn read(path: &Path) -> Result<Vec<u8>, ExportError> {
    let file = fs::File::open(path).map_err(|_| ExportError::Invalid)?;
    let mut bytes = vec![];
    file.take(INPUT_LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| ExportError::Invalid)?;
    if bytes.len() as u64 > INPUT_LIMIT {
        return Err(ExportError::TooLarge);
    }
    Ok(bytes)
}

pub(crate) fn unused_directory(root: &Path, base: &str) -> Result<PathBuf, ExportError> {
    (1..=500)
        .map(|n| {
            root.join(if n == 1 {
                base.into()
            } else {
                format!("{base}-{n}")
            })
        })
        .find(|path| {
            fs::symlink_metadata(path).is_err_and(|err| err.kind() == io::ErrorKind::NotFound)
        })
        .ok_or(ExportError::Write)
}

pub(crate) fn facts<'a>(
    memory: &'a [BrandFact],
    kind: &'a str,
) -> impl DoubleEndedIterator<Item = &'a str> {
    memory
        .iter()
        .filter(move |fact| fact.kind == kind)
        .map(|fact| fact.value.trim())
        .filter(|value| !value.is_empty())
}

pub(crate) struct Style<'a> {
    pub accent: u32,
    pub font: &'a str,
}

impl<'a> Style<'a> {
    pub fn new(memory: &'a [BrandFact]) -> Self {
        let accent = facts(memory, "color")
            .find_map(|s| {
                let hex = s.strip_prefix('#')?;
                let value = u32::from_str_radix(hex, 16).ok()?;
                match hex.len() {
                    3 => Some(((value & 0xf00) << 8 | (value & 0xf0) << 4 | value & 0xf) * 17),
                    6 => Some(value),
                    _ => None,
                }
            })
            .unwrap_or(0x254E70);
        Self {
            accent,
            font: facts(memory, "font").next_back().unwrap_or("Arial"),
        }
    }

    pub fn heading(&self) -> rust_xlsxwriter::Format {
        let [_, r, g, b] = self.accent.to_be_bytes();
        let text = if 299 * r as u32 + 587 * g as u32 + 114 * b as u32 > 150_000 {
            rust_xlsxwriter::Color::Black
        } else {
            rust_xlsxwriter::Color::White
        };
        rust_xlsxwriter::Format::new()
            .set_bold()
            .set_font_name(self.font)
            .set_background_color(self.accent)
            .set_font_color(text)
    }

    pub fn body(&self) -> rust_xlsxwriter::Format {
        rust_xlsxwriter::Format::new().set_font_name(self.font)
    }
}

pub(crate) fn csv_cell(text: &str) -> String {
    if text.trim_start().starts_with(['=', '+', '-', '@']) || text.starts_with(['\t', '\r', '\n']) {
        format!("'{text}")
    } else {
        text.into()
    }
}

pub(crate) fn xml(text: &str) -> String {
    let text = text.replace(
        |c: char| c.is_control() && !matches!(c, '\t' | '\r' | '\n'),
        "",
    );
    quick_xml::escape::escape(&text).into_owned()
}
