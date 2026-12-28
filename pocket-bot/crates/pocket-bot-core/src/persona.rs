use std::sync::LazyLock;

use regex::RegexSet;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PersonaId {
    #[default]
    Lucas,
    Walt,
    Arnold,
    Alan,
    Carlos,
}

impl PersonaId {
    pub const fn locked_edition() -> Self {
        match option_env!("POCKET_BOT_EDITION") {
            Some(id) => match id.as_bytes() {
                b"lucas" => Self::Lucas,
                b"walt" => Self::Walt,
                b"arnold" => Self::Arnold,
                b"alan" => Self::Alan,
                b"carlos" => Self::Carlos,
                _ => panic!("Invalid Pocket Bot edition"),
            },
            None => Self::Lucas,
        }
    }

    pub fn edition_profile(self) -> EditionProfile {
        macro_rules! room {
            ($id:literal, $name:literal, $room:literal, $subtitle:literal, $rail:literal, $badge:literal, $prop:literal) => {
                EditionProfile {
                    window_title: concat!("Pocket Bot · ", $name),
                    product_name: concat!("Pocket Bot ", $name),
                    bundle_identifier: concat!("com.likepolling.pocketbot.", $id),
                    room_name: $room,
                    room_subtitle: $subtitle,
                    room_rail: $rail,
                    room_badge: $badge,
                    room_prop: $prop,
                    icon_asset: concat!("figures/", $id, ".png"),
                }
            };
        }
        match self {
            Self::Lucas => room!(
                "lucas",
                "Lucas",
                "Founder’s Creative Loft",
                "Clear the desk. Start with what matters.",
                "Idea Stack",
                "",
                "slate"
            ),
            Self::Walt => room!(
                "walt",
                "Walt",
                "CEO Strategy Study",
                "One decision. One owner. One next step.",
                "Next Move",
                "DECISION LOCKED",
                "desk"
            ),
            Self::Arnold => room!(
                "arnold",
                "Arnold",
                "CFO / Ops Workshop",
                "Put the evidence on the table.",
                "Evidence Desk",
                "ALL CLEAR",
                "grid"
            ),
            Self::Alan => room!(
                "alan",
                "Alan",
                "Sound Studio",
                "Listen first. Change one thing at a time.",
                "Mix Desk",
                "Studio Safe",
                "meters"
            ),
            Self::Carlos => room!(
                "carlos",
                "Carlos",
                "Creative War Room",
                "Find the buyer’s story. Test one idea.",
                "Hook Wall",
                "SHIP IT",
                "pin"
            ),
        }
    }

    pub const fn all() -> [Self; 5] {
        [
            Self::Lucas,
            Self::Walt,
            Self::Arnold,
            Self::Alan,
            Self::Carlos,
        ]
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Lucas => "lucas",
            Self::Walt => "walt",
            Self::Arnold => "arnold",
            Self::Alan => "alan",
            Self::Carlos => "carlos",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        Self::all()
            .into_iter()
            .find(|persona| persona.as_str() == id)
    }

    pub fn card(self) -> PartnerCard {
        let (
            display_name,
            role,
            accent_color,
            tagline,
            tone,
            emotion,
            pushback,
            line,
            voice_id,
            speaker_id,
            speed,
            description,
        ) = match self {
            Self::Lucas => (
                "Lucas",
                "Founder",
                "#b91c1c",
                "Start with what matters.",
                "Use plain language, first-party evidence and one thing a buyer can act on.",
                "Be warm and direct. Acknowledge the concern before picking a next move.",
                "Don’t willy nilly this: check the numbers and drop unnecessary steps.",
                "Start with the one outcome a buyer wants and one way to prove it. Skip the rest for now.",
                "am_adam",
                11,
                1.03,
                "Direct American English",
            ),
            Self::Walt => (
                "Walt",
                "Company lead",
                "#e85325",
                "Make the next decision clear.",
                "Name the decision, owner and next step.",
                "Stay calm when priorities pile up.",
                "Surface conflicts before changing course.",
                "Pick the decision that unblocks the most work, then give it one owner.",
                "bm_george",
                26,
                0.97,
                "Steady British English",
            ),
            Self::Arnold => (
                "Arnold",
                "Operations and finance",
                "#4f6ef7",
                "Check the evidence.",
                "Separate checked facts from estimates.",
                "Be even and specific, even when news is bad.",
                "Do not treat missing evidence as a zero.",
                "First write down what you can verify. Mark the gaps before acting on the total.",
                "am_michael",
                16,
                0.94,
                "Measured American English",
            ),
            Self::Alan => (
                "Alan",
                "Audio engineer",
                "#1f7a68",
                "Listen, then change one thing.",
                "Use concrete, reversible steps.",
                "Give practical encouragement without overpromising.",
                "Preserve the source and compare before committing.",
                "Try one change on a copy, then compare it with the original before doing more.",
                "bm_daniel",
                24,
                0.99,
                "Relaxed British English",
            ),
            Self::Carlos => (
                "Carlos",
                "Sales and marketing",
                "#8b5cf6",
                "Give the buyer a reason to care.",
                "Use plain buyer language and an actionable test.",
                "Be upbeat without hype.",
                "Challenge claims without a measurable result.",
                "Lead with the buyer’s problem, then test one promise you can actually prove.",
                "am_fenrir",
                14,
                1.06,
                "Lively American English",
            ),
        };
        PartnerCard {
            spec: "partner_card_v3",
            id: self,
            display_name,
            role,
            accent_color,
            tagline,
            edition: self.edition_profile(),
            tone_rules: vec![
                tone,
                "You are the buyer’s personal brand manager. Stay in your lane.",
            ],
            emotion_rules: vec![emotion],
            pushback_rules: vec![pushback],
            example_dialogues: vec![ExampleDialogue {
                user: "Where should I start?",
                partner: line,
            }],
            voice_profile: VoiceProfile {
                voice_id,
                model_id: "kokoro-82m-sherpa-onnx",
                speaker_id,
                speed,
                description,
            },
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct ExampleDialogue {
    pub user: &'static str,
    pub partner: &'static str,
}

#[derive(Clone, Debug, Serialize)]
pub struct VoiceProfile {
    pub voice_id: &'static str,
    pub model_id: &'static str,
    pub speaker_id: u32,
    pub speed: f32,
    pub description: &'static str,
}

#[derive(Clone, Debug, Serialize)]
pub struct EditionProfile {
    pub window_title: &'static str,
    pub product_name: &'static str,
    pub bundle_identifier: &'static str,
    pub room_name: &'static str,
    pub room_subtitle: &'static str,
    pub room_rail: &'static str,
    pub room_badge: &'static str,
    pub room_prop: &'static str,
    pub icon_asset: &'static str,
}

#[derive(Clone, Debug, Serialize)]
pub struct PartnerCard {
    pub spec: &'static str,
    pub id: PersonaId,
    pub display_name: &'static str,
    pub role: &'static str,
    pub accent_color: &'static str,
    pub tagline: &'static str,
    pub edition: EditionProfile,
    pub tone_rules: Vec<&'static str>,
    pub emotion_rules: Vec<&'static str>,
    pub pushback_rules: Vec<&'static str>,
    pub example_dialogues: Vec<ExampleDialogue>,
    pub voice_profile: VoiceProfile,
}

pub fn validate_no_private_data(card: &PartnerCard) -> Result<(), String> {
    static PRIVATE: LazyLock<RegexSet> = LazyLock::new(|| {
        RegexSet::new([
            r"(?i)[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}",
            r"(?i)\b[a-z]{2}\d{2}(?: ?[a-z0-9]){11,30}\b",
            r"\b(?:\d{3}-\d{2}-\d{4}|\d{3}[. ]\d{3}[. ]\d{3}-\d{2}|\d{9,})\b",
            r"(?i)\b(?:iban|ssn|nif|tax id|routing number|bank account|personal account|machu\s+picchu|merrill)\b",
        ])
        .expect("valid private-data patterns")
    });
    let profile = &card.voice_profile;
    let fields = [
        card.spec,
        card.id.as_str(),
        card.display_name,
        card.role,
        card.accent_color,
        card.tagline,
        card.edition.window_title,
        card.edition.product_name,
        card.edition.bundle_identifier,
        card.edition.room_name,
        card.edition.room_subtitle,
        card.edition.room_rail,
        card.edition.room_badge,
        card.edition.room_prop,
        card.edition.icon_asset,
        profile.voice_id,
        profile.model_id,
        profile.description,
    ];
    let examples = card
        .example_dialogues
        .iter()
        .flat_map(|line| [line.user, line.partner]);
    if fields
        .into_iter()
        .chain(card.tone_rules.iter().copied())
        .chain(card.emotion_rules.iter().copied())
        .chain(card.pushback_rules.iter().copied())
        .chain(examples)
        .any(|field| PRIVATE.is_match(field))
    {
        return Err("Partner card contains a private-data pattern.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn locked_edition_matches_the_build_target_and_has_its_own_room() {
        let id = PersonaId::locked_edition();
        assert_eq!(
            id.as_str(),
            option_env!("POCKET_BOT_EDITION").unwrap_or("lucas")
        );
        let card = id.card();
        assert_eq!(
            card.edition.window_title,
            format!("Pocket Bot · {}", card.display_name)
        );
        assert_eq!(
            card.edition.bundle_identifier,
            format!("com.likepolling.pocketbot.{}", id.as_str())
        );
        assert_eq!(
            card.edition.icon_asset,
            format!("figures/{}.png", id.as_str())
        );
        let rooms: HashSet<_> = PersonaId::all()
            .into_iter()
            .map(|id| id.edition_profile().room_name)
            .collect();
        assert_eq!(rooms.len(), PersonaId::all().len());
    }

    use super::*;
    use std::collections::HashSet;

    #[test]
    fn built_in_cards_have_distinct_voices_and_pass_privacy_checks() {
        let mut voices = HashSet::new();
        let mut speakers = HashSet::new();
        let mut responses = HashSet::new();
        for (id, color) in PersonaId::all()
            .into_iter()
            .zip(["#b91c1c", "#e85325", "#4f6ef7", "#1f7a68", "#8b5cf6"])
        {
            let card = id.card();
            assert_eq!(card.spec, "partner_card_v3");
            assert_eq!(PersonaId::from_id(id.as_str()), Some(id));
            assert_eq!(card.accent_color, color);
            assert!(!card.tone_rules.is_empty());
            assert!(!card.emotion_rules.is_empty());
            assert!(!card.pushback_rules.is_empty());
            assert!(voices.insert(card.voice_profile.voice_id));
            assert!(speakers.insert(card.voice_profile.speaker_id));
            assert!(responses.insert(card.example_dialogues[0].partner));
            validate_no_private_data(&card).unwrap();
        }
        assert_eq!(PersonaId::default(), PersonaId::Lucas);
        assert_eq!(PersonaId::from_id("unknown"), None);
    }

    #[test]
    fn privacy_guard_checks_rules_profiles_and_both_sides_of_examples() {
        let mut card = PersonaId::Lucas.card();
        card.pushback_rules = vec!["Please send the bank account."];
        assert!(validate_no_private_data(&card).is_err());
        let mut card = PersonaId::Walt.card();
        card.voice_profile.description = "name@example.invalid";
        assert!(validate_no_private_data(&card).is_err());
        for (user, partner) in [("123-45-6789", "No"), ("Please check", "Merrill")] {
            let mut card = PersonaId::Alan.card();
            card.example_dialogues = vec![ExampleDialogue { user, partner }];
            assert!(validate_no_private_data(&card).is_err());
        }
    }
}
