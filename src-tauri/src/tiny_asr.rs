//! Tiny ASR, the speech recognizer that ships inside the app: the default model,
//! and the one that takes over when another model cannot transcribe.
//!
//! A recognition runs in exactly one language, so `Auto` first asks the bundled
//! language detector, which decides from the first 30 seconds of speech.

use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use tinyasr::lid::{Mode, Model as LanguageDetector};
use tinyasr::{DEFAULT_BEAM, DEFAULT_CONTEXT_SCORE, Models, Transcription};

use crate::dictionary::DictionaryContext;
use crate::settings::TranscriptionLanguage;
use crate::transcription::TranscriptionError;

pub const TINY_ASR_MODEL_ID: &str = "tiny-asr";
pub const TINY_ASR_RUNTIME: &str = "tinyasr";

const DETECTOR_FILE: &str = "tinylid.bin";
const VOICE_ACTIVITY_FILE: &str = "silero_vad.onnx";

const LANGUAGES: [TranscriptionLanguage; 8] = [
    TranscriptionLanguage::Ko,
    TranscriptionLanguage::En,
    TranscriptionLanguage::Ja,
    TranscriptionLanguage::Zh,
    TranscriptionLanguage::Es,
    TranscriptionLanguage::Vi,
    TranscriptionLanguage::Fr,
    TranscriptionLanguage::De,
];

/// The model file for a language, and the code the file knows it by.
fn recognizer(language: TranscriptionLanguage) -> (&'static str, &'static str) {
    match language {
        TranscriptionLanguage::Ko => ("ko.tzf", "ko"),
        TranscriptionLanguage::Auto | TranscriptionLanguage::En => ("en-ru-uk.tzf", "en"),
        TranscriptionLanguage::Ja => ("ja.tzf", "ja"),
        TranscriptionLanguage::Zh => ("zh.tzf", "zh-Hans"),
        TranscriptionLanguage::Es => ("en-es-it-pt.tzf", "es"),
        TranscriptionLanguage::Vi => ("vi.tzf", "vi"),
        TranscriptionLanguage::Fr => ("fr-de.tzf", "fr"),
        TranscriptionLanguage::De => ("fr-de.tzf", "de"),
    }
}

/// Beyond four threads the engine gets slower.
const MAX_THREADS: usize = 4;
/// Two, so that going back and forth between two languages does not reload.
const MAX_LOADED_MODELS: usize = 2;
/// Audio handed over at once. The engine drops what it has finished with, so an
/// hour-long recording needs no second copy in memory.
const FEED_SAMPLES: usize = 30 * tinyasr::SAMPLE_RATE as usize;
/// 300 ms of silence put before the audio. A word that starts with the first
/// sample is often not heard, and full sentences come out as well as without it.
const LEAD_IN_SAMPLES: usize = tinyasr::SAMPLE_RATE as usize * 3 / 10;
/// How sure the detector must be of a language the user did not list. A short
/// Korean word can pass for Japanese at up to 0.67. On one-second FLEURS clips a
/// higher bar gained Korean and English 1% and cost the other languages a fifth.
const CONFIDENT_UNLISTED_LANGUAGE: f32 = 0.7;
/// Below this the detector is guessing, as it does for many single words. The
/// recognizer of the wrong language mostly hears nothing in them, so a second one
/// may be tried.
const GUESSED_LANGUAGE: f32 = 0.1;
/// How likely the second language must be, compared to the first. On single Korean
/// words cut from FLEURS, trying it raised the right ones from half to 94% of those
/// that Korean recognition gets. Up to 10 of 218 English ones got a wrong word
/// instead of none; without this limit it was 27.
const PLAUSIBLE_SECOND_LANGUAGE: f32 = 0.3;
/// The speech the detector listens to.
const DETECTED_SAMPLES: usize = 30 * tinyasr::SAMPLE_RATE as usize;

struct Loaded {
    /// The most recently used comes first.
    models: Vec<(&'static str, Arc<Models>)>,
    detector: Option<Arc<LanguageDetector>>,
}

static LOADED: Mutex<Loaded> = Mutex::new(Loaded {
    models: Vec::new(),
    detector: None,
});

/// Whether every model file is in place. Only a source checkout that has not
/// fetched them lacks any.
pub fn is_ready() -> bool {
    LANGUAGES
        .into_iter()
        .map(|language| recognizer(language).0)
        .chain([DETECTOR_FILE, VOICE_ACTIVITY_FILE])
        .all(|file| model_directory().join(file).is_file())
}

/// `samples` are 16 kHz mono. Returns an empty text when nobody speaks.
pub fn transcribe(
    samples: &[f32],
    language: TranscriptionLanguage,
    language_hints: &[TranscriptionLanguage],
    dictionary: &DictionaryContext,
) -> Result<String, TranscriptionError> {
    let languages = match language {
        TranscriptionLanguage::Auto => likely_languages(samples, language_hints)?,
        language => vec![language],
    };
    let mut text = String::new();
    for language in languages {
        text = recognize(samples, language, dictionary)?;
        if !text.is_empty() {
            break;
        }
    }
    Ok(text)
}

fn recognize(
    samples: &[f32],
    language: TranscriptionLanguage,
    dictionary: &DictionaryContext,
) -> Result<String, TranscriptionError> {
    let (file, code) = recognizer(language);
    let models = load_models(file)?;
    let mut recognition =
        Transcription::new(&models, code, DEFAULT_BEAM).map_err(TranscriptionError::Engine)?;
    let terms = dictionary
        .canonical_terms()
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>();
    recognition.set_context_phrases(&terms, DEFAULT_CONTEXT_SCORE);

    let mut text = String::new();
    recognition.push(&[0.0; LEAD_IN_SAMPLES]);
    for chunk in samples.chunks(FEED_SAMPLES) {
        recognition.push(chunk);
        append_words(&mut text, &mut recognition);
    }
    recognition.finish();
    append_words(&mut text, &mut recognition);
    Ok(text)
}

fn append_words(text: &mut String, recognition: &mut Transcription) {
    for word in recognition.flatten() {
        if !text.is_empty() && !word.join {
            text.push(' ');
        }
        text.push_str(&word.text);
    }
}

/// The languages to recognize in, the likeliest first. The second one is for when
/// the first was a guess and nothing is understood in it.
fn likely_languages(
    samples: &[f32],
    hints: &[TranscriptionLanguage],
) -> Result<Vec<TranscriptionLanguage>, TranscriptionError> {
    let detector = load_detector()?;
    let mut speech = Vec::new();
    for stretch in samples.chunks(FEED_SAMPLES) {
        speech.extend(detector.speech(stretch).unwrap_or_default());
        if speech.len() >= DETECTED_SAMPLES {
            break;
        }
    }
    // A quick "yes" is too short to count as speech here, yet it can be recognized.
    let heard = !speech.is_empty();
    let probabilities = detector.predict(if heard { &speech } else { samples }, Mode::Fast);
    let rank = |candidates: &[TranscriptionLanguage]| {
        let codes = candidates.iter().map(|language| recognizer(*language).1);
        let among = detector.restrict(&probabilities, &codes.collect::<Vec<_>>());
        let mut ranked = candidates
            .iter()
            .map(|language| {
                // The detector says "zh" where the recognizer says "zh-Hans".
                let code = recognizer(*language).1.split('-').next();
                let index = detector
                    .languages()
                    .iter()
                    .position(|name| Some(name.as_str()) == code);
                (*language, index.map_or(0.0, |index| among[index]))
            })
            .collect::<Vec<_>>();
        ranked.sort_by(|(_, one), (_, other)| other.total_cmp(one));
        ranked
    };
    Ok(choose_languages(rank, heard, hints))
}

/// The languages the user listed win unless the detector is sure of another one.
fn choose_languages(
    rank: impl Fn(&[TranscriptionLanguage]) -> Vec<(TranscriptionLanguage, f32)>,
    heard: bool,
    hints: &[TranscriptionLanguage],
) -> Vec<TranscriptionLanguage> {
    let mut listed = hints.to_vec();
    listed.retain(|hint| *hint != TranscriptionLanguage::Auto);
    let open = rank(&LANGUAGES)[0];
    let ranked = rank(if listed.is_empty() {
        &LANGUAGES
    } else {
        &listed
    });
    let trusted = heard && (listed.contains(&open.0) || open.1 >= CONFIDENT_UNLISTED_LANGUAGE);
    let (language, confidence) = if trusted { open } else { ranked[0] };
    let guessed = !heard || confidence < GUESSED_LANGUAGE;
    let plausible = ranked[0].1 * PLAUSIBLE_SECOND_LANGUAGE;
    let others = ranked
        .into_iter()
        .filter(|(other, score)| guessed && *other != language && *score >= plausible)
        .map(|(other, _)| other);
    std::iter::once(language)
        .chain(others)
        .take(MAX_LOADED_MODELS)
        .collect()
}

fn load_models(file: &'static str) -> Result<Arc<Models>, TranscriptionError> {
    let mut loaded = lock_loaded();
    if let Some(index) = loaded.models.iter().position(|(name, _)| *name == file) {
        let entry = loaded.models.remove(index);
        let models = entry.1.clone();
        loaded.models.insert(0, entry);
        return Ok(models);
    }
    let path = model_file(file)?;
    let mut models = Models::load_file(&path, model_file(VOICE_ACTIVITY_FILE)?)
        .map_err(|error| TranscriptionError::Engine(format!("Tiny ASR {file}: {error}")))?;
    models.set_threads(threads());
    let models = Arc::new(models);
    loaded.models.truncate(MAX_LOADED_MODELS - 1);
    loaded.models.insert(0, (file, models.clone()));
    Ok(models)
}

fn load_detector() -> Result<Arc<LanguageDetector>, TranscriptionError> {
    let mut loaded = lock_loaded();
    if let Some(detector) = &loaded.detector {
        return Ok(detector.clone());
    }
    let engine_error =
        |error: &str| TranscriptionError::Engine(format!("Tiny ASR language detection: {error}"));
    let voice_activity = std::fs::read(model_file(VOICE_ACTIVITY_FILE)?)
        .map_err(|error| engine_error(&error.to_string()))?;
    let mut detector =
        LanguageDetector::from_file(model_file(DETECTOR_FILE)?).map_err(engine_error)?;
    detector.set_vad(&voice_activity).map_err(engine_error)?;
    let detector = Arc::new(detector);
    loaded.detector = Some(detector.clone());
    Ok(detector)
}

/// A panic while holding the lock leaves only complete entries behind.
fn lock_loaded() -> std::sync::MutexGuard<'static, Loaded> {
    LOADED
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn threads() -> usize {
    std::thread::available_parallelism().map_or(1, |cores| cores.get().min(MAX_THREADS))
}

fn model_file(name: &str) -> Result<PathBuf, TranscriptionError> {
    let path = model_directory().join(name);
    if path.is_file() {
        Ok(path)
    } else {
        Err(TranscriptionError::ModelMissing(path))
    }
}

fn model_directory() -> &'static PathBuf {
    static DIRECTORY: OnceLock<PathBuf> = OnceLock::new();
    DIRECTORY.get_or_init(|| {
        let bundled = std::env::current_exe()
            .ok()
            .and_then(|executable| {
                let parent = executable.parent()?;
                #[cfg(windows)]
                {
                    let beside = parent.join("tinyasr");
                    if beside.is_dir() {
                        return Some(beside);
                    }
                    let resources = parent.join("resources").join("tinyasr");
                    if resources.is_dir() {
                        return Some(resources);
                    }
                }
                Some(parent.parent()?.join("Resources/tinyasr"))
            })
            .unwrap_or_default();
        // `cargo test` and `tauri dev` run outside an app bundle.
        #[cfg(debug_assertions)]
        if !bundled.is_dir() {
            return PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/resources/tinyasr"));
        }
        bundled
    })
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;
    use crate::settings::DictionaryEntry;
    use crate::transcription::{RuntimeTranscriber, Transcriber, TranscriptionRequest};

    #[test]
    fn a_language_the_user_did_not_list_must_be_certain() {
        use TranscriptionLanguage::{Auto, En, Es, Ja, Ko};
        let choose = |scores: &[(TranscriptionLanguage, f32)], heard, hints: &[_]| {
            let rank = |candidates: &[TranscriptionLanguage]| {
                let mut ranked = candidates
                    .iter()
                    .map(|language| {
                        let score = scores.iter().find(|(scored, _)| scored == language);
                        (*language, score.map_or(0.0, |(_, score)| *score))
                    })
                    .collect::<Vec<_>>();
                ranked.sort_by(|(_, one), (_, other)| other.total_cmp(one));
                ranked
            };
            choose_languages(rank, heard, hints)
        };
        let japanese = |confidence| [(Ja, confidence), (Ko, 0.2), (En, 0.1)];
        assert_eq!(choose(&japanese(0.67), true, &[En, Ko]), [Ko]);
        assert_eq!(choose(&japanese(0.9), true, &[En, Ko]), [Ja]);
        assert_eq!(choose(&japanese(0.3), true, &[En, Ja]), [Ja]);
        assert_eq!(choose(&japanese(0.3), true, &[Auto]), [Ja]);

        // A guess leaves room for a second language, but only for a listed one.
        let guess = [(Ja, 0.09), (Ko, 0.05), (En, 0.02)];
        assert_eq!(choose(&guess, true, &[En, Ko, Es]), [Ko, En]);
        assert_eq!(choose(&guess, true, &[Ko]), [Ko]);
        assert_eq!(choose(&[(Ko, 0.05), (En, 0.01)], true, &[En, Ko]), [Ko]);
        assert_eq!(choose(&guess, true, &[]), [Ja, Ko]);
        assert_eq!(choose(&japanese(0.9), false, &[En, Ko]), [Ko, En]);
    }

    /// `say` speaks, so this needs macOS and the fetched models.
    #[test]
    #[ignore = "needs the models from scripts/fetch-tinyasr-models.mjs and the voices of macOS"]
    fn transcribes_and_detects_spoken_languages() {
        let folder = tempfile::tempdir().expect("tempdir");
        let speak = |voice: &str, text: &str| {
            let path = folder.path().join(format!("{voice}-{}.wav", text.len()));
            let status = std::process::Command::new("/usr/bin/say")
                .args(["-v", voice, "--data-format=LEI16@16000", "-o"])
                .args([path.as_os_str(), text.as_ref()])
                .status()
                .expect("say");
            assert!(status.success(), "{voice}");
            path
        };
        let korean = speak("Yuna", "오늘 회의에서 수파베이스를 쓰기로 했습니다.");
        let english = speak("Samantha", "We moved the meeting to Friday morning.");
        let vietnamese = speak("Linh", "Chúng tôi đã chuyển cuộc họp sang sáng thứ Sáu.");
        let quick = speak("Yuna", "[[rate 260]] [[slnc 400]] 네. [[slnc 400]]");
        let dictionary = DictionaryContext::compile(
            true,
            &[DictionaryEntry {
                id: "1".into(),
                term: "Supabase".into(),
                aliases: Vec::new(),
                enabled: true,
            }],
        );
        let silence = folder.path().join("silence.wav");
        let mut writer = hound::WavWriter::create(
            &silence,
            hound::WavSpec {
                channels: 1,
                sample_rate: tinyasr::SAMPLE_RATE,
                bits_per_sample: 16,
                sample_format: hound::SampleFormat::Int,
            },
        )
        .expect("wav");
        for index in 0..2 * tinyasr::SAMPLE_RATE {
            // Loud enough to pass for a signal, but nobody speaks.
            writer
                .write_sample(if index / 40 % 2 == 0 { 400_i16 } else { -400 })
                .expect("sample");
        }
        writer.finalize().expect("wav");
        let transcriber = RuntimeTranscriber::new(folder.path());
        let listed = |audio_path: &Path, language_hints: &[TranscriptionLanguage]| {
            transcriber
                .transcribe_execution(TranscriptionRequest {
                    audio_path,
                    model_id: TINY_ASR_MODEL_ID,
                    language: TranscriptionLanguage::Auto,
                    language_hints,
                    dictionary: &dictionary,
                })
                .expect("transcript")
                .text
        };
        let auto = |audio_path: &Path| listed(audio_path, &[]);
        assert_eq!(auto(&korean), "오늘 회의에서 Supabase를 쓰기로 했습니다.");
        assert_eq!(auto(&english), "We moved the meeting to Friday morning.");
        assert!(auto(&vietnamese).to_lowercase().contains("cuộc họp"));
        assert_eq!(auto(&silence), "");
        let hints = [TranscriptionLanguage::En, TranscriptionLanguage::Ko];
        assert_eq!(listed(&quick, &hints), "네.");
        assert_eq!(listed(&silence, &hints), "");
        assert!(lock_loaded().models.len() <= MAX_LOADED_MODELS);
    }
}
