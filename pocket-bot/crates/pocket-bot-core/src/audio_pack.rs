use std::{
    collections::{HashSet, VecDeque},
    fs::{self, File},
    io::{self, Cursor},
    path::{Path, PathBuf},
};

use ebur128::{EbuR128, Mode};
use image::{DynamicImage, ImageFormat, ImageReader, Rgb, RgbImage, imageops::FilterType};
use lofty::{
    config::WriteOptions,
    file::TaggedFileExt,
    prelude::Accessor,
    probe::Probe,
    tag::{ItemKey, Tag, TagExt, TagType},
};
use symphonia::{
    core::{
        audio::SampleBuffer, codecs::DecoderOptions, errors::Error as DecodeError,
        formats::FormatOptions, io::MediaSourceStream, meta::MetadataOptions, probe::Hint,
    },
    default::{get_codecs, get_probe},
};

use crate::jobs::Step;

const CATEGORIES: [(&str, &str, &[&str]); 16] = [
    (
        "MUSCDrum",
        "01_Drums",
        &[
            "drum", "kick", "snare", "tom", "hat", "hihat", "clap", "cymbal",
        ],
    ),
    (
        "MUSCPerc",
        "01_Drums",
        &["perc", "percussion", "shaker", "conga", "tambourine"],
    ),
    (
        "MUSCBass",
        "02_Bass",
        &["bass", "sub", "808", "baixo", "bajo"],
    ),
    ("MUSCSynt", "04_Keys_Synths", &["synth", "arp", "pad"]),
    (
        "VOXHuman",
        "03_Vocals",
        &["vox", "voice", "vocal", "vocals", "voz"],
    ),
    ("MUSCGtr", "05_Guitars_Inst", &["gtr", "guitar", "guitarra"]),
    (
        "MUSCKey",
        "04_Keys_Synths",
        &["keys", "piano", "organ", "rhodes"],
    ),
    (
        "MUSCInst",
        "05_Guitars_Inst",
        &["inst", "instrumental", "strings", "brass"],
    ),
    ("DSGNRise", "06_FX_Ambience", &["riser", "rise", "uplifter"]),
    (
        "DSGNDown",
        "06_FX_Ambience",
        &["down", "downlifter", "fall", "downer"],
    ),
    ("DSGNBoom", "06_FX_Ambience", &["boom", "impact", "hit"]),
    ("DSGNGlit", "06_FX_Ambience", &["glitch", "stutter"]),
    ("DSGNDron", "06_FX_Ambience", &["drone"]),
    ("DSGNMisc", "06_FX_Ambience", &["fx", "sfx"]),
    ("FOLYMisc", "06_FX_Ambience", &["foley", "footstep"]),
    (
        "AMBAtmo",
        "06_FX_Ambience",
        &["atmo", "ambience", "ambient", "roomtone"],
    ),
];

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

pub struct Output {
    pub folder: PathBuf,
    pub steps: Vec<Step>,
    pub copy: String,
}

pub fn protected(path: &Path) -> bool {
    let mut previous = String::new();
    for part in path.components() {
        let part = part.as_os_str().to_string_lossy().to_ascii_lowercase();
        if part == "ableton live"
            || part == ".pocketbot-trash"
            || part.ends_with(".reason")
            || (previous == "project" && part == "samples")
        {
            return true;
        }
        previous = part;
    }
    false
}

pub fn supports(path: &Path) -> bool {
    !protected(path) && matches!(extension(path).as_str(), "wav" | "flac" | "mp3")
}

fn extension(path: &Path) -> String {
    path.extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase()
}

fn words(name: &str) -> Vec<String> {
    let mut result = String::new();
    let mut lower = false;
    for c in name.chars() {
        if lower && c.is_uppercase() {
            result.push(' ');
        }
        result.push(c);
        lower = c.is_lowercase();
    }
    result
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase)
        .collect()
}

fn stem(path: &Path) -> String {
    path.file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn master_rank(path: &Path) -> usize {
    let words = words(&stem(path));
    if words.iter().any(|s| {
        matches!(
            s.as_str(),
            "ref" | "reference" | "referência" | "referencia"
        )
    }) {
        0
    } else if words
        .iter()
        .any(|s| matches!(s.as_str(), "master" | "mastered" | "máster"))
    {
        2
    } else if words.iter().any(|s| s == "mixdown") {
        1
    } else {
        0
    }
}

pub fn master(files: &[PathBuf]) -> Option<&Path> {
    let mut eligible = files.iter().filter(|p| supports(p));
    let first = eligible.next()?;
    let mut best = first;
    let mut rank = master_rank(first);
    let mut tied = false;
    for path in eligible {
        let next = master_rank(path);
        if next > rank {
            (best, rank, tied) = (path, next, false);
        } else if next == rank {
            tied = true;
        }
    }
    (!tied).then_some(best.as_path())
}

fn component(raw: &str, fallback: &str) -> String {
    let text: String = raw
        .chars()
        .filter(|c| c.is_alphanumeric())
        .take(64)
        .collect();
    if text.is_empty() {
        fallback.into()
    } else {
        text
    }
}

fn fresh(root: &Path, name: &str) -> io::Result<PathBuf> {
    for i in 1..=500 {
        let path = root.join(if i == 1 {
            name.into()
        } else {
            format!("{name} {i}")
        });
        match fs::symlink_metadata(&path) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(path),
            Err(e) => return Err(e),
            Ok(_) => {}
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "Output folder unavailable",
    ))
}

fn ucs(path: &Path, default_pack: &str) -> (&'static str, &'static str, String, String, String) {
    let name = stem(path);
    let (prefix, rest) = name.split_once('_').unwrap_or(("", ""));
    let explicit = CATEGORIES
        .iter()
        .find(|(id, _, _)| id.eq_ignore_ascii_case(prefix));
    let (fx, pack) = if explicit.is_some() {
        rest.rsplit_once('_').unwrap_or((rest, default_pack))
    } else {
        (name.as_str(), default_pack)
    };
    let tokens = words(fx);
    let (id, group, _) = explicit
        .or_else(|| {
            CATEGORIES.iter().find(|(_, _, aliases)| {
                tokens.iter().any(|word| {
                    aliases.iter().any(|a| {
                        word == a
                            || word.strip_prefix(a).is_some_and(|tail| {
                                !tail.is_empty() && tail.bytes().all(|b| b.is_ascii_digit())
                            })
                    })
                })
            })
        })
        .unwrap_or(&CATEGORIES[13]);
    let group = if tokens.iter().any(|t| {
        matches!(
            t.as_str(),
            "master" | "mastered" | "máster" | "reference" | "ref" | "mixdown"
        )
    }) {
        "07_Master_Refs"
    } else {
        group
    };
    let bpm = tokens
        .iter()
        .find_map(|word| {
            word.trim_end_matches("bpm")
                .parse::<u16>()
                .ok()
                .filter(|n| (40..=300).contains(n))
        })
        .or_else(|| {
            fx.rsplit(|c: char| !c.is_ascii_digit())
                .next()?
                .parse::<u16>()
                .ok()
                .filter(|n| (40..=300).contains(n))
        });
    (
        id,
        group,
        component(fx, "Stem"),
        component(pack, "Pack"),
        bpm.map(|n| n.to_string()).unwrap_or_default(),
    )
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn csv_field(s: &str) -> String {
    if s.starts_with(['=', '+', '-', '@', '\t', '\r', '\n']) {
        format!("'{s}")
    } else {
        s.into()
    }
}

pub fn organize(files: &[PathBuf], root: &Path, locale: &str) -> Result<Output> {
    let locale = Language::new(locale);
    let folder = fresh(root, "UCS")?;
    let pack = component(
        &root.file_name().unwrap_or_default().to_string_lossy(),
        "Pack",
    );
    let mut steps = Vec::new();
    let mut taken = HashSet::new();
    let mut index = csv::Writer::from_writer(Vec::new());
    let mut undo = csv::Writer::from_writer(Vec::new());
    index.write_record(["File", "UCS", "BPM", "Pack"])?;
    undo.write_record(["Original", "Copy", "Operation"])?;
    let mut rows = String::new();
    for from in files.iter().filter(|p| supports(p)) {
        let (id, group, fx, pack, bpm) = ucs(from, &pack);
        let ext = extension(from);
        let mut name = format!("{id}_{fx}_{pack}.{ext}");
        let mut n = 1;
        while !taken.insert(format!("{group}/{name}").to_lowercase()) {
            n += 1;
            name = format!("{id}_{fx}V{n}_{pack}.{ext}");
        }
        let relative = format!("{group}/{name}");
        index.write_record([relative.as_str(), id, &bpm, &pack])?;
        undo.write_record([
            csv_field(&from.to_string_lossy()),
            relative.clone(),
            "copy".into(),
        ])?;
        rows.push_str(&format!(
            "<li><a href=\"{}\">{}</a> · {} · {} · {}</li>",
            escape(&relative),
            escape(&name),
            id,
            bpm,
            escape(&pack)
        ));
        steps.push(Step::Copy {
            from: from.clone(),
            to: folder.join(relative),
        });
    }
    if steps.is_empty() {
        return Err("No supported stems".into());
    }
    let search = locale.pick([
        "Sample search",
        "Pesquisar amostras",
        "Pesquisar amostras",
        "Buscar muestras",
    ]);
    let html = format!(
        "<!doctype html><html lang=\"{}\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{search}</title><style>body{{font:1rem system-ui;margin:2rem}}li{{margin:.5rem 0;overflow-wrap:anywhere}}</style><h1>{search}</h1><label>{search} <input type=\"search\"></label><ul>{rows}</ul><script>const q=document.querySelector('input');q.oninput=()=>{{for(const row of document.querySelectorAll('li'))row.hidden=!row.textContent.toLowerCase().includes(q.value.trim().toLowerCase());}};</script></html>",
        locale.code()
    );
    let copy = [
        "00 - Sample Search.html",
        "00 - Sample Index.csv",
        "_UCS_Rename_Undo_Log.csv",
    ]
    .join("\n");
    steps.extend([
        Step::Create {
            to: folder.join("00 - Sample Search.html"),
            contents: html,
        },
        Step::CreateBytes {
            to: folder.join("00 - Sample Index.csv"),
            contents: index.into_inner()?,
        },
        Step::CreateBytes {
            to: folder.join("_UCS_Rename_Undo_Log.csv"),
            contents: undo.into_inner()?,
        },
    ]);
    Ok(Output {
        folder,
        steps,
        copy,
    })
}

struct Language(usize);

impl Language {
    fn new(code: &str) -> Self {
        Self(match code {
            "pt-PT" => 1,
            "pt" | "pt-BR" => 2,
            "es" | "es-ES" => 3,
            _ => 0,
        })
    }

    fn pick<T: Copy>(&self, options: [T; 4]) -> T {
        options[self.0]
    }

    fn code(&self) -> &str {
        self.pick(["en", "pt-PT", "pt-BR", "es"])
    }
}

struct Decoded {
    rate: u32,
    channels: u32,
    frames: usize,
    lufs: f64,
    dbtp: f64,
    bass: Option<f64>,
    start: usize,
    hook: Vec<f32>,
}

// Fourth-order low-pass; compare bass-only mid/side power (near 1 means mono-compatible).
struct LowPass {
    b: [f64; 3],
    a: [f64; 2],
    z: [f64; 2],
}

impl LowPass {
    fn new(rate: u32, q: f64) -> Self {
        let w = std::f64::consts::TAU * 120.0 / f64::from(rate);
        let norm = 1.0 + w.sin() / (2.0 * q);
        let b = (1.0 - w.cos()) / (2.0 * norm);
        Self {
            b: [b, 2.0 * b, b],
            a: [-2.0 * w.cos() / norm, 2.0 / norm - 1.0],
            z: [0.0; 2],
        }
    }

    fn next(&mut self, x: f64) -> f64 {
        let y = self.b[0] * x + self.z[0];
        self.z = [
            self.b[1] * x - self.a[0] * y + self.z[1],
            self.b[2] * x - self.a[1] * y,
        ];
        y
    }
}

fn decode(path: &Path) -> Result<Decoded> {
    let mut hint = Hint::new();
    hint.with_extension(&extension(path));
    let input = MediaSourceStream::new(Box::new(File::open(path)?), Default::default());
    let mut format = get_probe()
        .format(
            &hint,
            input,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )?
        .format;
    let track = format.default_track().ok_or("No audio track")?;
    let id = track.id;
    let mut decoder = get_codecs().make(&track.codec_params, &DecoderOptions { verify: true })?;
    let mut meter = None;
    let mut spec = (0, 0);
    let (mut mid, mut side) = (0.0, 0.0);
    let mut low = None;
    let (mut frames, mut start, mut power, mut best) = (0, 0, 0.0, -1.0);
    let (mut window, mut hook) = (VecDeque::<f32>::new(), Vec::new());
    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(DecodeError::IoError(e)) if e.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.into()),
        };
        if packet.track_id() != id {
            continue;
        }
        let decoded = decoder.decode(&packet)?;
        let format = *decoded.spec();
        let this = (format.rate, format.channels.count() as u32);
        if meter.is_none() {
            if !matches!(this.1, 1 | 2) || !(8_000..=192_000).contains(&this.0) {
                return Err("Choose a mono or stereo master at 8–192 kHz".into());
            }
            spec = this;
            meter = Some(EbuR128::new(spec.1, spec.0, Mode::I | Mode::TRUE_PEAK)?);
            low = Some(std::array::from_fn::<_, 2, _>(|_| {
                [LowPass::new(spec.0, 0.54), LowPass::new(spec.0, 1.31)]
            }));
        }
        if this != spec {
            return Err("Audio format changed mid-track".into());
        }
        let mut buffer = SampleBuffer::<f32>::new(decoded.capacity() as u64, format);
        buffer.copy_interleaved_ref(decoded);
        let samples = buffer.samples();
        if samples.iter().any(|x| !x.is_finite()) {
            return Err("Audio contains invalid samples".into());
        }
        meter.as_mut().unwrap().add_frames_f32(samples)?;
        let block_frames = spec.0 as usize * 30;
        let block = block_frames * spec.1 as usize;
        for frame in samples.chunks_exact(spec.1 as usize) {
            if let [l, r] = frame {
                let [left, right] = low.as_mut().unwrap();
                let x = left[0].next(f64::from(*l));
                let y = right[0].next(f64::from(*r));
                let l = left[1].next(x);
                let r = right[1].next(y);
                if frames >= spec.0 as usize / 20 {
                    mid += (l + r).powi(2);
                    side += (l - r).powi(2);
                }
            }
            for &sample in frame {
                if window.len() == block {
                    power -= f64::from(window.pop_front().unwrap()).powi(2);
                }
                power += f64::from(sample).powi(2);
                window.push_back(sample);
            }
            frames += 1;
            if frames % block_frames == 0 && power > best {
                start = frames - block_frames;
                best = power;
                hook.clear();
                hook.extend(window.iter().copied());
            }
        }
    }
    let meter = meter.ok_or("No decoded audio")?;
    let (rate, channels) = spec;
    if frames == 0 {
        return Err("No decoded audio".into());
    }
    if frames % (rate as usize * 30) != 0 && power > best {
        start = frames - window.len() / channels as usize;
        hook.clear();
        hook.extend(window);
    }
    let peak = (0..channels)
        .map(|c| meter.true_peak(c))
        .collect::<std::result::Result<Vec<_>, _>>()?
        .into_iter()
        .fold(0.0, f64::max);
    Ok(Decoded {
        rate,
        channels,
        frames,
        lufs: meter.loudness_global()?,
        dbtp: 20.0 * peak.log10(),
        bass: if channels == 1 {
            Some(1.0)
        } else if (mid + side) / frames as f64 > 4e-8 {
            Some((mid - side) / (mid + side))
        } else {
            None
        },
        start,
        hook,
    })
}

fn metadata(path: &Path) -> Tag {
    let mut tag = Tag::new(TagType::Id3v2);
    if let Ok(file) = Probe::open(path).and_then(Probe::read) {
        if let Some(source) = file.primary_tag().or_else(|| file.first_tag()) {
            for key in [
                ItemKey::TrackTitle,
                ItemKey::TrackArtist,
                ItemKey::AlbumTitle,
                ItemKey::Genre,
                ItemKey::Isrc,
            ] {
                if let Some(value) = source.get_string(key) {
                    tag.insert_text(key, value.to_owned());
                }
            }
        }
    }
    if tag.title().is_none() {
        tag.set_title(stem(path));
    }
    tag
}

fn clip(decoded: &Decoded, seconds: usize, tag: &Tag) -> Result<(Vec<u8>, f64, f64)> {
    let channels = decoded.channels as usize;
    let limit = (decoded.rate as usize * seconds * channels).min(decoded.hook.len());
    let tail = decoded.hook.len() - limit;
    let power = |samples: &[f32]| samples.iter().map(|&x| f64::from(x).powi(2)).sum::<f64>();
    let offset = if tail > 0 && power(&decoded.hook[tail..]) > power(&decoded.hook[..limit]) {
        tail
    } else {
        0
    };
    let mut cursor = Cursor::new(Vec::new());
    let mut wav = hound::WavWriter::new(
        &mut cursor,
        hound::WavSpec {
            channels: channels as u16,
            sample_rate: decoded.rate,
            bits_per_sample: 24,
            sample_format: hound::SampleFormat::Int,
        },
    )?;
    for &x in &decoded.hook[offset..offset + limit] {
        wav.write_sample(
            (f64::from(x) * 8_388_608.0)
                .round()
                .clamp(-8_388_608.0, 8_388_607.0) as i32,
        )?;
    }
    wav.finalize()?;
    cursor.set_position(0);
    tag.save_to(&mut cursor, WriteOptions::default())?;
    Ok((
        cursor.into_inner(),
        (decoded.start + offset / channels) as f64 / f64::from(decoded.rate),
        (decoded.start + (offset + limit) / channels) as f64 / f64::from(decoded.rate),
    ))
}

fn cover(files: &[PathBuf]) -> Result<(Vec<u8>, bool)> {
    let art = files.iter().find(|p| {
        !protected(p) && matches!(extension(p).as_str(), "png" | "jpeg" | "jpg" | "webp")
    });
    let image = if let Some(path) = art {
        let mut reader = ImageReader::open(path)?.with_guessed_format()?;
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(12_000);
        limits.max_image_height = Some(12_000);
        reader.limits(limits);
        reader
            .decode()?
            .resize_to_fill(3000, 3000, FilterType::Triangle)
            .to_rgb8()
    } else {
        RgbImage::from_fn(3000, 3000, |x, y| {
            let t = (((x as f64 - 1900.0).hypot(y as f64 - 1200.0) / 2200.0).min(1.0) * 65.0) as u8;
            Rgb([79 - t, 91 - t, 99 - t])
        })
    };
    let mut cursor = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(image).write_to(&mut cursor, ImageFormat::Jpeg)?;
    Ok((cursor.into_inner(), art.is_none()))
}

pub fn release(files: &[PathBuf], root: &Path, locale: &str) -> Result<Output> {
    let source = master(files).ok_or("Choose one master")?;
    let locale = Language::new(locale);
    let audio = decode(source)?;
    let tag = metadata(source);
    let (clip15, start15, end15) = clip(&audio, 15, &tag)?;
    let (clip30, start30, end30) = clip(&audio, 30, &tag)?;
    let (art, draft) = cover(files)?;
    let folder = fresh(root, "Release")?;
    let t = |row| locale.pick(row);
    let fits = t(["in range", "no intervalo", "na faixa", "en rango"]);
    let review = t(["review", "a rever", "revisar", "revisar"]);
    let pending = t(["[fill in]", "[preencher]", "[preencher]", "[completar]"]);
    let field = |key| {
        tag.get_string(key)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(pending)
            .replace(['\n', '\r'], " ")
    };
    let format_num = |v: f64| {
        if !v.is_finite() {
            return "—".to_owned();
        }
        let s = format!("{v:.2}");
        if locale.0 == 0 {
            s
        } else {
            s.replace('.', ",")
        }
    };
    let copy = [
        "DistroKid / Spotify".to_owned(),
        format!(
            "{}: {}",
            t([
                "Track title",
                "Título da faixa",
                "Título da faixa",
                "Título de la pista"
            ]),
            field(ItemKey::TrackTitle)
        ),
        format!(
            "{}: {}",
            t(["Artist", "Artista", "Artista", "Artista"]),
            field(ItemKey::TrackArtist)
        ),
        format!(
            "{}: {}",
            t([
                "Release title",
                "Título do lançamento",
                "Título do lançamento",
                "Título del lanzamiento"
            ]),
            field(ItemKey::AlbumTitle)
        ),
        format!(
            "{}: {}",
            t(["Genre", "Género", "Gênero", "Género"]),
            field(ItemKey::Genre)
        ),
        format!("ISRC: {}", field(ItemKey::Isrc)),
        format!(
            "{}: {pending}",
            t([
                "Release date / credits / explicit lyrics",
                "Data / créditos / letra explícita",
                "Data / créditos / letra explícita",
                "Fecha / créditos / letra explícita"
            ])
        ),
        format!(
            "{}: {pending}",
            t([
                "Spotify pitch: story, mood, promotion",
                "Proposta para Spotify: história, ambiente, promoção",
                "Proposta para Spotify: história, clima, divulgação",
                "Propuesta para Spotify: historia, ambiente, promoción"
            ])
        ),
        format!(
            "{}: {} · {} s",
            t(["Source", "Origem", "Origem", "Origen"]),
            source.file_name().unwrap_or_default().to_string_lossy(),
            format_num(audio.frames as f64 / f64::from(audio.rate))
        ),
        format!(
            "{}: {} LUFS (≈ −14 LUFS; {})",
            t([
                "Integrated loudness",
                "Sonoridade integrada",
                "Sonoridade integrada",
                "Sonoridad integrada"
            ]),
            format_num(audio.lufs),
            if (-14.5..=-13.5).contains(&audio.lufs) {
                fits
            } else {
                review
            }
        ),
        format!(
            "{}: {} dBTP (−1.4…−1.0 dBTP; {})",
            t(["True peak", "Pico real", "Pico real", "Pico real"]),
            format_num(audio.dbtp),
            if (-1.4..=-1.0).contains(&audio.dbtp) {
                fits
            } else {
                review
            }
        ),
        format!(
            "{} <120 Hz: {}",
            t([
                "Mono bass",
                "Graves em mono",
                "Graves em mono",
                "Graves en mono"
            ]),
            match audio.bass {
                Some(bass) => format!(
                    "{} ({})",
                    if bass >= 0.95 { fits } else { review },
                    format_num(bass)
                ),
                None => t([
                    "not enough bass to assess",
                    "graves insuficientes para avaliar",
                    "graves insuficientes para avaliar",
                    "graves insuficientes para evaluar"
                ])
                .into(),
            }
        ),
        t([
            "Preview clips: automatic, audition before posting.",
            "Excerto automático: ouve antes de publicar.",
            "Trechos automáticos: ouça antes de publicar.",
            "Fragmentos automáticos: escucha antes de publicar.",
        ])
        .into(),
        format!("15s.wav: {} → {} s", format_num(start15), format_num(end15)),
        format!("30s.wav: {} → {} s", format_num(start30), format_num(end30)),
        format!(
            "3000.jpg: 3000 × 3000{}",
            if draft {
                t([
                    " · draft, replace or approve",
                    " · rascunho, substituir ou aprovar",
                    " · rascunho, substitua ou aprove",
                    " · borrador, sustituye o aprueba",
                ])
            } else {
                ""
            }
        ),
    ]
    .join("\n");
    let steps = vec![
        Step::CreateBytes {
            to: folder.join("15s.wav"),
            contents: clip15,
        },
        Step::CreateBytes {
            to: folder.join("30s.wav"),
            contents: clip30,
        },
        Step::CreateBytes {
            to: folder.join("3000.jpg"),
            contents: art,
        },
        Step::Create {
            to: folder.join("DistroKid - Spotify.txt"),
            contents: copy.clone(),
        },
    ];
    Ok(Output {
        folder,
        steps,
        copy,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_ucs_ids_are_preserved_and_live_projects_are_excluded() {
        for (id, group, _) in CATEGORIES {
            let path = PathBuf::from(format!("{id}_MyEffect128_MyPack.wav"));
            let actual = ucs(&path, "WrongPack");
            assert_eq!(
                (
                    actual.0,
                    actual.1,
                    actual.2.as_str(),
                    actual.3.as_str(),
                    actual.4.as_str()
                ),
                (id, group, "MyEffect128", "MyPack", "128")
            );
        }
        for path in [
            "Take.reason",
            "Take.reason/safe.wav",
            "Ableton Live/Exports/one.wav",
            "Project/Samples/one.wav",
        ] {
            assert!(protected(Path::new(path)), "{path}");
            assert!(!supports(Path::new(path)), "{path}");
        }
        let root = tempfile::tempdir().unwrap();
        assert!(organize(&[], root.path(), "en").is_err());
        assert!(release(&[], root.path(), "en").is_err());
        let bad = root.path().join("bad.wav");
        fs::write(&bad, b"not a wave").unwrap();
        assert!(release(&[bad], root.path(), "en").is_err());
        assert!(!root.path().join("Release").exists());
    }

    #[test]
    fn hook_selection_includes_the_final_full_window() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("Master.wav");
        let rate = 8_000;
        for (loud_from, expected_start) in [(30, 10), (0, 0)] {
            let mut wav = hound::WavWriter::create(
                &path,
                hound::WavSpec {
                    channels: 1,
                    sample_rate: rate,
                    bits_per_sample: 16,
                    sample_format: hound::SampleFormat::Int,
                },
            )
            .unwrap();
            for frame in 0..40 * rate {
                let loud = (loud_from..loud_from + 10).contains(&(frame / rate));
                wav.write_sample(if loud { 16_000_i16 } else { 0 }).unwrap();
            }
            wav.finalize().unwrap();
            let decoded = decode(&path).unwrap();
            assert_eq!(decoded.start, (expected_start * rate) as usize);
            assert_eq!(decoded.hook.len(), (30 * rate) as usize);
            let (bytes, start, end) = clip(&decoded, 15, &metadata(&path)).unwrap();
            assert_eq!(
                (start, end),
                if loud_from == 30 {
                    (25.0, 40.0)
                } else {
                    (0.0, 15.0)
                }
            );
            let mut clip = hound::WavReader::new(Cursor::new(bytes)).unwrap();
            assert!(clip.samples::<i32>().any(|sample| sample.unwrap() != 0));
        }
    }

    #[test]
    fn loudness_true_peak_and_bass_phase_follow_known_signals() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("Master.wav");
        for (frequency, polarity, expected) in [(1000.0, 1.0, None), (60.0, -1.0, Some(-1.0))] {
            let mut wav = hound::WavWriter::create(
                &path,
                hound::WavSpec {
                    channels: 2,
                    sample_rate: 48_000,
                    bits_per_sample: 32,
                    sample_format: hound::SampleFormat::Float,
                },
            )
            .unwrap();
            for sample in 0..48_000 {
                let x = 0.25
                    * (std::f64::consts::TAU * frequency * sample as f64 / 48_000.0).sin() as f32;
                wav.write_sample(x).unwrap();
                wav.write_sample(x * polarity).unwrap();
            }
            wav.finalize().unwrap();
            let result = decode(&path).unwrap();
            assert!(
                (result.dbtp - 20.0 * 0.25_f64.log10()).abs() < 0.15,
                "{}",
                result.dbtp
            );
            if frequency == 1000.0 {
                assert!((result.lufs - (-12.04)).abs() < 0.2, "{}", result.lufs);
            }
            assert_eq!(result.bass, expected);
            let tag = metadata(&path);
            let (bytes, start, end) = clip(&result, 15, &tag).unwrap();
            assert_eq!((start, end), (0.0, 1.0));
            let tagged = Probe::new(Cursor::new(bytes))
                .guess_file_type()
                .unwrap()
                .read()
                .unwrap();
            assert_eq!(
                tagged.first_tag().unwrap().title().as_deref(),
                Some("Master")
            );
        }
    }
}
