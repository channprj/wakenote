//! Tiny ASR, the speech recognizer that ships inside the app: the default model,
//! and the one that takes over when another model cannot transcribe.
//!
//! A recognition runs in exactly one language, so `Auto` first asks the bundled
//! language detector, which decides from the first 30 seconds of speech.

use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use tinyasr::lid::Model as LanguageDetector;
use tinyasr::{DEFAULT_BEAM, DEFAULT_CONTEXT_SCORE, Models, Transcription};

use crate::dictionary::DictionaryContext;
use crate::settings::TranscriptionLanguage;
use crate::transcription::TranscriptionError;

pub const TINY_ASR_MODEL_ID: &str = "tiny-asr";
pub const TINY_ASR_RUNTIME: &str = "tinyasr";

const DETECTOR_FILE: &str = "tinylid.bin";
const VOICE_ACTIVITY_FILE: &str = "silero_vad.onnx";

const LANGUAGES: [TranscriptionLanguage; 7] = [
    TranscriptionLanguage::Ko,
    TranscriptionLanguage::En,
    TranscriptionLanguage::Ja,
    TranscriptionLanguage::Zh,
    TranscriptionLanguage::Es,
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
/// How sure the detector must be of a language the user did not list. A short
/// Korean word can pass for Japanese at up to 0.67. On one-second FLEURS clips a
/// higher bar gained Korean and English 1% and cost the other languages a fifth.
const CONFIDENT_UNLISTED_LANGUAGE: f32 = 0.7;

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
    let language = match language {
        TranscriptionLanguage::Auto => detect_language(samples, language_hints)?,
        language => language,
    };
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

fn detect_language(
    samples: &[f32],
    hints: &[TranscriptionLanguage],
) -> Result<TranscriptionLanguage, TranscriptionError> {
    let detector = load_detector()?;
    let detect = |candidates: &[TranscriptionLanguage]| {
        let codes = candidates
            .iter()
            .map(|language| recognizer(*language).1)
            .collect::<Vec<_>>();
        let (code, confidence) = detector.detect(samples, &codes)?;
        let index = codes.iter().position(|candidate| *candidate == code)?;
        Some((candidates[index], confidence))
    };
    Ok(choose_language(detect, hints))
}

/// The languages the user listed win unless the detector is sure of another one.
fn choose_language(
    detect: impl Fn(&[TranscriptionLanguage]) -> Option<(TranscriptionLanguage, f32)>,
    hints: &[TranscriptionLanguage],
) -> TranscriptionLanguage {
    let listed = hints
        .iter()
        .copied()
        .filter(|hint| *hint != TranscriptionLanguage::Auto)
        .collect::<Vec<_>>();
    match detect(&LANGUAGES) {
        Some((language, confidence))
            if listed.is_empty()
                || listed.contains(&language)
                || confidence >= CONFIDENT_UNLISTED_LANGUAGE =>
        {
            language
        }
        // Nobody speaks, so any language gives the same empty text.
        None => TranscriptionLanguage::En,
        Some((language, _)) => detect(&listed).map_or(language, |(language, _)| language),
    }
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
            .and_then(|executable| Some(executable.parent()?.parent()?.join("Resources/tinyasr")))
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
        use TranscriptionLanguage::{Auto, En, Ja, Ko};
        let choose = |confidence: f32, hints: &[TranscriptionLanguage]| {
            choose_language(
                |candidates| {
                    if candidates.contains(&Ja) {
                        Some((Ja, confidence))
                    } else {
                        Some((*candidates.last()?, 0.9))
                    }
                },
                hints,
            )
        };
        assert_eq!(choose(0.67, &[En, Ko]), Ko);
        assert_eq!(choose(0.9, &[En, Ko]), Ja);
        assert_eq!(choose(0.3, &[En, Ja]), Ja);
        assert_eq!(choose(0.3, &[Auto]), Ja);
        assert_eq!(choose_language(|_| None, &[Ko]), En);
    }

    /// `say` speaks, so this needs macOS and the fetched models.
    #[test]
    #[ignore = "needs the models from scripts/fetch-tinyasr-models.mjs and the voices of macOS"]
    fn transcribes_and_detects_spoken_languages() {
        let folder = tempfile::tempdir().expect("tempdir");
        let speak = |voice: &str, text: &str| {
            let path = folder.path().join(format!("{voice}.wav"));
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
        let auto = |audio_path: &Path| {
            transcriber
                .transcribe_execution(TranscriptionRequest {
                    audio_path,
                    model_id: TINY_ASR_MODEL_ID,
                    language: TranscriptionLanguage::Auto,
                    language_hints: &[],
                    dictionary: &dictionary,
                })
                .expect("transcript")
                .text
        };
        assert_eq!(auto(&korean), "오늘 회의에서 Supabase를 쓰기로 했습니다.");
        assert_eq!(auto(&english), "We moved the meeting to Friday morning.");
        assert_eq!(auto(&silence), "");
        assert!(lock_loaded().models.len() <= MAX_LOADED_MODELS);
    }
}
