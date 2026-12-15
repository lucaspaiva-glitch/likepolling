use anyhow::{ensure, Result};
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, ZipWriter};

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
        let cleaned: String = line
            .chars()
            .filter(|&c| c == '\t' || !c.is_control() && c != '\u{fffe}' && c != '\u{ffff}')
            .collect();
        write!(
            zip,
            r#"<w:p><w:r><w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,
            quick_xml::escape::escape(&cleaned)
        )?;
    }
    zip.write_all(b"</w:body></w:document>")?;
    Ok(zip.finish()?.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
