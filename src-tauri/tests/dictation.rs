use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicI64, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use chrono::{TimeZone, Utc};
use tauri_plugin_global_shortcut::Shortcut;
use wakenote::cloud_transcription::{FailureCategory, TranscriptionFailure};
use wakenote::commands::AppBackend;
use wakenote::dictation::{
    CanceledDictation, DictationAction, DictationCancelKeys, DictationCaptureHealth,
    DictationFailure, DictationHotkeyMode, DictationMicrophoneInput, DictationMixSession,
    DictationModifierShortcuts, DictationProcessOutcome, DictationRecording, DictationRuntime,
    DictationShortcutEvent, DictationStage, ModifierShortcut, ModifierShortcutRuntime,
    ShortcutAction, ShortcutRegistrationChange, active_dictation_shortcuts,
    archive_dictation_recording, candidate_dictation_settings, dictation_cancel_shortcuts,
    modifier_shortcut, prepare_dictation_audio, shortcut_registration_change,
    transcribe_and_type_dictation_recording, transcribe_dictation_recording,
    transcribe_dictation_recording_execution, validate_dictation_shortcut,
};
use wakenote::dictionary::DictionaryContext;
use wakenote::live_capture::{
    AudioFrame, AudioInputBackend, AudioInputConfig, AudioStreamHandle, LiveCaptureError,
};
use wakenote::queue::{QueueIssueCode, QueueJobStatus};
use wakenote::recorder::{ChunkMetadata, ChunkSource, RecordedChunk, TranscriptionStatus};
use wakenote::settings::{
    AppSettings, AudioFormat, CaptureMicrophoneEntry, DictionaryEntry, MicrophoneSlot,
    SettingsPatch, TranscriptionLanguage,
};
use wakenote::transcription::{
    Transcriber, TranscriptionError, TranscriptionExecution, TranscriptionRequest,
    TranscriptionUsage,
};
use wakenote::voice_leveling::{
    AudioFrameProcessor, VoiceAwareMicrophoneProcessor, VoiceLevelingPolicy,
};

struct ScalingProcessor(f32);

#[test]
fn toggle_hotkey_records_until_the_next_distinct_press() {
    use DictationAction::*;
    use DictationHotkeyMode::Toggle;
    use DictationShortcutEvent::*;
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    assert_eq!(runtime.handle_hotkey_event(Pressed, Toggle), StartRecording);
    assert_eq!(runtime.handle_hotkey_event(Pressed, Toggle), Ignore);
    assert_eq!(runtime.handle_hotkey_event(Released, Toggle), Ignore);
    assert_eq!(runtime.stage(), DictationStage::Recording);
    assert_eq!(
        runtime.handle_hotkey_event(Pressed, Toggle),
        StopAndTranscribe
    );
    assert_eq!(runtime.handle_hotkey_event(Pressed, Toggle), Ignore);
    assert_eq!(runtime.handle_hotkey_event(Released, Toggle), Ignore);
    assert_eq!(runtime.stage(), DictationStage::Transcribing);
    // The microphone is still being closed.
    assert_eq!(runtime.handle_hotkey_event(Pressed, Toggle), Ignore);
    runtime.finish();
    // Key repeat after completion must not start a fresh recording.
    assert_eq!(runtime.handle_hotkey_event(Pressed, Toggle), Ignore);
    assert_eq!(runtime.handle_hotkey_event(Released, Toggle), Ignore);
    assert_eq!(runtime.handle_hotkey_event(Pressed, Toggle), StartRecording);
}

/// Records until the capture ends on its own, as at the time limit.
fn record_until_the_limit(
    runtime: &mut DictationRuntime<ScriptedDictationInput>,
    mode: DictationHotkeyMode,
) -> u64 {
    assert_eq!(
        runtime.handle_hotkey_event(DictationShortcutEvent::Pressed, mode),
        DictationAction::StartRecording
    );
    if mode == DictationHotkeyMode::Toggle {
        runtime.handle_hotkey_event(DictationShortcutEvent::Released, mode);
    }
    let id = runtime
        .begin_recording(
            AppSettings::default(),
            Utc::now(),
            [MicrophoneSlot::Primary],
        )
        .unwrap();
    runtime.stop_if_recording(id).unwrap().unwrap();
    id
}

#[test]
fn the_press_that_was_meant_to_end_a_recording_after_the_limit_does_nothing() {
    use DictationAction::*;
    use DictationHotkeyMode::{Hold, Toggle};
    use DictationShortcutEvent::*;
    let later = |seconds| Instant::now() + Duration::from_secs(seconds);

    // While the text is worked on, however long that takes.
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    let id = record_until_the_limit(&mut runtime, Toggle);
    assert_eq!(
        runtime.handle_hotkey_event_at(Pressed, Toggle, later(90)),
        Ignore
    );
    assert!(runtime.is_operation_active(id));
    assert_eq!(runtime.handle_hotkey_event(Released, Toggle), Ignore);

    // Right after the text was typed, but only once.
    let id = {
        runtime.finish();
        record_until_the_limit(&mut runtime, Toggle)
    };
    assert!(runtime.finish_if_active(id));
    assert_eq!(runtime.handle_hotkey_event(Pressed, Toggle), Ignore);
    assert_eq!(runtime.stage(), DictationStage::Idle);
    runtime.handle_hotkey_event(Released, Toggle);
    assert_eq!(runtime.handle_hotkey_event(Pressed, Toggle), StartRecording);
    runtime.finish();
    runtime.handle_hotkey_event(Released, Toggle);

    // Not long after it, and not when the user has done something else since.
    let id = record_until_the_limit(&mut runtime, Toggle);
    assert!(runtime.finish_if_active(id));
    assert_eq!(
        runtime.handle_hotkey_event_at(Pressed, Toggle, later(30)),
        StartRecording
    );
    runtime.finish();
    runtime.handle_hotkey_event(Released, Toggle);
    record_until_the_limit(&mut runtime, Toggle);
    assert!(runtime.cancel_active());
    assert_eq!(runtime.handle_hotkey_event(Pressed, Toggle), StartRecording);
    runtime.finish();
    runtime.handle_hotkey_event(Released, Toggle);

    // A hold shortcut ends with its release, so its next press is a new one.
    let id = record_until_the_limit(&mut runtime, Hold);
    assert_eq!(runtime.handle_hotkey_event(Released, Hold), Ignore);
    assert!(runtime.finish_if_active(id));
    assert_eq!(runtime.handle_hotkey_event(Pressed, Hold), StartRecording);
}

#[test]
fn hold_toggle_and_enhanced_hotkeys_do_not_take_over_each_others_recordings() {
    use DictationAction::*;
    use DictationHotkeyMode::*;
    use DictationShortcutEvent::*;
    for (owner, other) in [
        (Hold, Toggle),
        (Toggle, Hold),
        (Enhanced, Toggle),
        (Hold, Enhanced),
    ] {
        let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
        assert_eq!(runtime.handle_hotkey_event(Pressed, owner), StartRecording);
        assert_eq!(runtime.handle_hotkey_event(Pressed, other), Ignore);
        assert_eq!(runtime.handle_hotkey_event(Released, other), Ignore);
        assert_eq!(runtime.stage(), DictationStage::Recording);
        if owner == Toggle {
            assert_eq!(runtime.handle_hotkey_event(Released, owner), Ignore);
            assert_eq!(
                runtime.handle_hotkey_event(Pressed, owner),
                StopAndTranscribe
            );
        } else {
            assert_eq!(
                runtime.handle_hotkey_event(Released, owner),
                StopAndTranscribe
            );
        }
    }
}

#[test]
fn the_main_key_of_enhanced_prompt_turns_a_held_dictation_into_a_prompt() {
    use DictationAction::*;
    use DictationHotkeyMode::*;
    use DictationShortcutEvent::*;
    for (enhanced, taken_over) in [("ctrl+shift+space", true), ("ctrl+alt+space", false)] {
        let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
        let settings = AppSettings {
            enhance_prompt_shortcut: enhanced.into(),
            ..Default::default()
        };
        assert_eq!(runtime.handle_hotkey_event(Pressed, Hold), StartRecording);
        runtime
            .begin_recording(settings, Utc::now(), [MicrophoneSlot::Primary])
            .unwrap();
        let (owner, other) = if taken_over {
            assert_eq!(
                runtime.handle_hotkey_event(Pressed, Enhanced),
                EnhanceRecording
            );
            (Enhanced, Hold)
        } else {
            assert_eq!(runtime.handle_hotkey_event(Pressed, Enhanced), Ignore);
            (Hold, Enhanced)
        };
        assert_eq!(runtime.held_hotkey(), Some(owner));
        assert_eq!(runtime.handle_hotkey_event(Released, other), Ignore);
        assert_eq!(
            runtime.handle_hotkey_event(Released, owner),
            StopAndTranscribe
        );
        let recorded = runtime.stop_recording().unwrap();
        assert_eq!(recorded.settings.dictation_enhance_prompt, taken_over);
    }
}

#[test]
fn letting_go_of_a_hold_hotkey_after_a_cancel_starts_and_types_nothing() {
    use DictationAction::*;
    use DictationShortcutEvent::*;
    for mode in [DictationHotkeyMode::Hold, DictationHotkeyMode::Enhanced] {
        let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
        assert_eq!(runtime.handle_hotkey_event(Pressed, mode), StartRecording);
        assert_eq!(runtime.held_hotkey(), Some(mode));
        assert!(runtime.cancel_active());
        assert_eq!(runtime.held_hotkey(), None);
        // Key repeat of the shortcut that is still down.
        assert_eq!(runtime.handle_hotkey_event(Pressed, mode), Ignore);
        assert_eq!(runtime.handle_hotkey_event(Released, mode), Ignore);
        assert_eq!(runtime.stage(), DictationStage::Idle);
        assert_eq!(runtime.handle_hotkey_event(Pressed, mode), StartRecording);
    }
}

fn shortcuts<const N: usize>(names: [&str; N]) -> Vec<Shortcut> {
    names.map(|name| name.parse().unwrap()).to_vec()
}

#[test]
fn escape_cancels_from_another_app_only_while_a_dictation_runs() {
    use DictationHotkeyMode::*;
    let settings = AppSettings {
        dictation_enabled: true,
        dictation_toggle_shortcut: "f6".into(),
        enhance_prompt_enabled: true,
        ..Default::default()
    };
    let keys = |stage, focused, held| dictation_cancel_shortcuts(&settings, stage, focused, held);
    for stage in [DictationStage::Recording, DictationStage::Transcribing] {
        assert_eq!(keys(stage, false, None), shortcuts(["escape"]));
        // The window and its open menus and dialogs handle Escape themselves.
        assert_eq!(keys(stage, true, Some(Hold)), []);
    }
    assert_eq!(keys(DictationStage::Idle, false, Some(Hold)), []);

    let held = |mode| keys(DictationStage::Recording, false, Some(mode));
    assert_eq!(held(Hold), shortcuts(["escape", "ctrl+shift+escape"]));
    assert_eq!(held(Enhanced), shortcuts(["escape", "ctrl+alt+escape"]));
    assert_eq!(held(Toggle), shortcuts(["escape"]));
}

#[test]
fn cancel_keys_never_take_the_users_shortcuts_or_force_quit() {
    let keys = |hold: &str, mode: &str| {
        let settings = AppSettings {
            dictation_enabled: true,
            dictation_shortcut: hold.into(),
            mode_shortcuts: [("business".to_string(), mode.to_string())].into(),
            ..Default::default()
        };
        dictation_cancel_shortcuts(
            &settings,
            DictationStage::Recording,
            false,
            Some(DictationHotkeyMode::Hold),
        )
    };
    assert_eq!(keys("rightalt", "f7"), shortcuts(["escape", "alt+escape"]));
    assert_eq!(keys("alt+cmd+d", "f7"), shortcuts(["escape"]));
    assert_eq!(keys("shift+alt+cmd", "f7"), shortcuts(["escape"]));
    assert_eq!(keys("ctrl+shift", "ctrl+shift+esc"), shortcuts(["escape"]));
    assert_eq!(keys("ctrl+escape", "f7"), shortcuts(["escape"]));
    assert_eq!(
        keys("ctrl+shift", "escape"),
        shortcuts(["ctrl+shift+escape"])
    );
}

/// Other apps lose a key for as long as it is in `taken`.
fn update_cancel_keys(
    keys: &mut DictationCancelKeys,
    taken: &mut Vec<Shortcut>,
    wanted: &[Shortcut],
    now: Instant,
) {
    let taken = RefCell::new(taken);
    keys.update(
        wanted,
        now,
        |key| {
            assert!(!taken.borrow().contains(&key), "registered twice");
            taken.borrow_mut().push(key);
            true
        },
        |key| {
            taken.borrow_mut().retain(|held| *held != key);
            true
        },
    );
}

#[test]
fn cancel_keys_go_back_to_other_apps_when_the_dictation_ends() {
    let now = Instant::now();
    let mut keys = DictationCancelKeys::default();
    let mut taken = Vec::new();
    let both = shortcuts(["escape", "ctrl+shift+escape"]);
    for _ in 0..2 {
        update_cancel_keys(&mut keys, &mut taken, &both, now);
        update_cancel_keys(&mut keys, &mut taken, &both, now);
        assert_eq!(taken, both);
        update_cancel_keys(&mut keys, &mut taken, &both[..1], now);
        assert_eq!(taken, both[..1]);
        update_cancel_keys(&mut keys, &mut taken, &[], now);
        assert!(taken.is_empty());
        assert_eq!(keys.wait(now), None);
    }
}

#[test]
fn escape_that_cancelled_does_not_repeat_into_the_other_app() {
    let now = Instant::now();
    let mut keys = DictationCancelKeys::default();
    let mut taken = Vec::new();
    let escape = shortcuts(["escape"]);
    update_cancel_keys(&mut keys, &mut taken, &escape, now);
    keys.pressed(now);
    update_cancel_keys(&mut keys, &mut taken, &[], now);
    assert_eq!(taken, escape, "the key is still down");
    keys.released();
    update_cancel_keys(&mut keys, &mut taken, &[], now);
    assert!(taken.is_empty());

    // The release may never arrive.
    update_cancel_keys(&mut keys, &mut taken, &escape, now);
    keys.pressed(now);
    update_cancel_keys(&mut keys, &mut taken, &[], now);
    let later = now + keys.wait(now).expect("a limit");
    assert_eq!(keys.wait(later), Some(Duration::ZERO));
    update_cancel_keys(&mut keys, &mut taken, &[], later);
    assert!(taken.is_empty());
    assert_eq!(keys.wait(later), None);
}

#[test]
fn a_cancel_key_that_fails_to_register_or_release_is_tried_again() {
    let now = Instant::now();
    let mut keys = DictationCancelKeys::default();
    let escape = shortcuts(["escape"]);
    let attempts = Cell::new(0);
    let attempt = |works: bool| {
        attempts.set(attempts.get() + 1);
        works
    };
    keys.update(&escape, now, |_| attempt(false), |_| unreachable!());
    keys.update(&escape, now, |_| attempt(true), |_| unreachable!());
    keys.update(&[], now, |_| unreachable!(), |_| attempt(false));
    keys.update(&[], now, |_| unreachable!(), |_| attempt(true));
    keys.update(&[], now, |_| unreachable!(), |_| unreachable!());
    assert_eq!(attempts.get(), 4);
}

#[test]
fn modifier_hotkeys_keep_independent_latches_and_modes() {
    use DictationHotkeyMode::*;
    use DictationShortcutEvent::*;
    let hold = modifier_shortcut("leftctrl").unwrap().unwrap();
    let toggle = modifier_shortcut("rightctrl").unwrap().unwrap();
    let released = ModifierShortcut::new(false, false, false, false);
    let mut registry = DictationModifierShortcuts::default();
    registry.register(hold, Hold).unwrap();
    registry.register(toggle, Toggle).unwrap();
    assert!(registry.register(toggle, Hold).is_err());
    assert!(registry.handle_modifiers(released).is_empty());
    assert_eq!(registry.handle_modifiers(hold), vec![(Pressed, Hold)]);
    assert!(registry.handle_modifiers(hold).is_empty());
    assert_eq!(registry.handle_modifiers(released), vec![(Released, Hold)]);
    assert_eq!(registry.handle_modifiers(toggle), vec![(Pressed, Toggle)]);
    assert_eq!(
        registry.handle_modifiers(released),
        vec![(Released, Toggle)]
    );
    registry.unregister(hold);
    assert!(!registry.is_registered(hold));
    assert!(registry.is_registered(toggle));
}

#[test]
fn toggle_preferences_migrate_validate_collisions_and_can_be_cleared() {
    let mut legacy = serde_json::to_value(AppSettings::default()).unwrap();
    legacy
        .as_object_mut()
        .unwrap()
        .remove("dictation_toggle_shortcut");
    let mut settings: AppSettings = serde_json::from_value(legacy).unwrap();
    assert_eq!(settings.dictation_shortcut, "ctrl+shift");
    assert!(settings.dictation_toggle_shortcut.is_empty());
    settings.dictation_enabled = true;
    settings.mode_cycle_shortcut.clear();
    assert_eq!(active_dictation_shortcuts(&settings).len(), 1);
    for shortcut in ["ctrl+shift", "ctrl+shift+d", "leftctrl"] {
        assert!(
            candidate_dictation_settings(
                &settings,
                &SettingsPatch {
                    dictation_toggle_shortcut: Some(shortcut.into()),
                    ..Default::default()
                }
            )
            .unwrap_err()
            .contains("overlaps")
        );
    }
    let settings = candidate_dictation_settings(
        &settings,
        &SettingsPatch {
            dictation_toggle_shortcut: Some(" Command + Shift + D ".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(settings.dictation_toggle_shortcut, "shift+cmd+d");
    assert_eq!(
        active_dictation_shortcuts(&settings)[1].1,
        ShortcutAction::Dictate(DictationHotkeyMode::Toggle)
    );
    assert!(
        candidate_dictation_settings(
            &settings,
            &SettingsPatch {
                enhance_prompt_enabled: Some(true),
                enhance_prompt_shortcut: Some("shift+cmd+d".into()),
                ..Default::default()
            }
        )
        .unwrap_err()
        .contains("overlaps")
    );
    let settings = candidate_dictation_settings(
        &settings,
        &SettingsPatch {
            dictation_toggle_shortcut: Some("  ".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(active_dictation_shortcuts(&settings).len(), 1);
}

#[test]
fn enhanced_prompt_shortcut_can_add_a_main_key_to_the_hold_shortcut() {
    let candidate = |hold: &str, enhanced: &str| {
        candidate_dictation_settings(
            &AppSettings {
                dictation_enabled: true,
                dictation_shortcut: hold.into(),
                enhance_prompt_shortcut: enhanced.into(),
                mode_cycle_shortcut: String::new(),
                ..Default::default()
            },
            &SettingsPatch {
                enhance_prompt_enabled: Some(true),
                ..Default::default()
            },
        )
    };
    for (hold, enhanced) in [("ctrl+shift", "ctrl+shift+space"), ("rightalt", "alt+p")] {
        assert!(candidate(hold, enhanced).is_ok(), "{hold}, {enhanced}");
    }
    // The extra modifier would end the held dictation before the main key.
    for (hold, enhanced) in [
        ("ctrl+shift", "ctrl+alt+shift+space"),
        ("leftctrl", "ctrl+shift+space"),
        ("ctrl+shift+space", "ctrl+shift+space"),
    ] {
        assert!(
            candidate(hold, enhanced)
                .unwrap_err()
                .contains("Enhanced Prompt shortcut overlaps Hold-to-dictate shortcut"),
            "{hold}, {enhanced}"
        );
    }
}

#[test]
fn enhanced_prompt_shortcut_is_distinct_and_does_not_overlap_a_modifier_trigger() {
    let settings = AppSettings {
        dictation_enabled: true,
        enhance_prompt_enabled: true,
        ..Default::default()
    };
    assert!(candidate_dictation_settings(&settings, &SettingsPatch::default()).is_ok());
    for shortcut in ["ctrl+alt+shift+space", "leftalt", "ctrl+alt"] {
        assert!(
            candidate_dictation_settings(
                &settings,
                &SettingsPatch {
                    enhance_prompt_shortcut: Some(shortcut.into()),
                    ..Default::default()
                }
            )
            .is_err()
        );
    }
    let modifier_primary = AppSettings {
        dictation_shortcut: "rightalt".into(),
        ..settings
    };
    assert!(candidate_dictation_settings(&modifier_primary, &SettingsPatch::default()).is_err());
    let valid = candidate_dictation_settings(
        &modifier_primary,
        &SettingsPatch {
            enhance_prompt_shortcut: Some(" Command + Shift + P ".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(valid.enhance_prompt_shortcut, "shift+cmd+p");
}

#[test]
fn mode_shortcuts_register_while_dictation_is_on_and_name_what_they_overlap() {
    let settings = AppSettings {
        dictation_enabled: true,
        ..Default::default()
    };
    let shortcuts = |shortcut: &str| SettingsPatch {
        mode_shortcuts: Some([("business".to_string(), shortcut.to_string())].into()),
        ..Default::default()
    };
    let chosen =
        candidate_dictation_settings(&settings, &shortcuts(" Command + Option + B ")).unwrap();
    assert_eq!(
        active_dictation_shortcuts(&chosen)[1..],
        [
            ("ctrl+alt+m".to_string(), ShortcutAction::NextMode),
            (
                "alt+cmd+b".to_string(),
                ShortcutAction::SelectMode("business".into())
            ),
        ]
    );
    let off = AppSettings {
        dictation_enabled: false,
        ..chosen.clone()
    };
    assert!(active_dictation_shortcuts(&off).is_empty());
    let cleared = candidate_dictation_settings(&chosen, &shortcuts("  ")).unwrap();
    assert!(cleared.mode_shortcuts.is_empty());

    for (shortcut, message) in [
        (
            "ctrl+shift+b",
            "Business shortcut overlaps Hold-to-dictate shortcut",
        ),
        (
            "ctrl+alt+m",
            "Business shortcut overlaps Next mode shortcut",
        ),
        ("ctrl+alt", "require a main key"),
    ] {
        let error = candidate_dictation_settings(&settings, &shortcuts(shortcut)).unwrap_err();
        assert!(error.contains(message), "{shortcut}: {error}");
    }
}

#[test]
fn only_the_default_next_mode_shortcut_gives_way_to_a_dictation_hotkey() {
    let settings = AppSettings {
        dictation_enabled: true,
        ..Default::default()
    };
    let hold = SettingsPatch {
        dictation_shortcut: Some("rightalt".into()),
        ..Default::default()
    };
    let candidate = candidate_dictation_settings(&settings, &hold).unwrap();
    assert_eq!(candidate.mode_cycle_shortcut, "");
    let chosen = AppSettings {
        mode_cycle_shortcut: "alt+f6".into(),
        ..settings
    };
    assert!(
        candidate_dictation_settings(&chosen, &hold)
            .unwrap_err()
            .contains("Next mode shortcut overlaps Hold-to-dictate shortcut")
    );
}

#[test]
fn a_mode_chosen_while_recording_applies_to_that_recording() {
    for (enhanced, expected) in [(false, "business"), (true, "standard")] {
        let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
        assert!(!runtime.change_output_mode("business"));
        let settings = AppSettings {
            dictation_enhance_prompt: enhanced,
            ..Default::default()
        };
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
        runtime
            .begin_recording(settings, Utc::now(), [MicrophoneSlot::Primary])
            .unwrap();
        assert_eq!(runtime.change_output_mode("business"), !enhanced);
        runtime.handle_shortcut_event(DictationShortcutEvent::Released);
        let recorded = runtime.stop_recording().unwrap();
        assert_eq!(recorded.settings.dictation_mode, expected);
        assert!(!runtime.change_output_mode("robot"));
    }
}

#[test]
fn choosing_a_mode_while_recording_always_names_it() {
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    assert_eq!(runtime.chosen_mode_message(), None);
    runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
    let operation_id = runtime
        .begin_recording(
            AppSettings {
                dictation_translation_language: TranscriptionLanguage::En,
                ..Default::default()
            },
            Utc::now(),
            [MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
        )
        .unwrap();
    let choose = |runtime: &mut DictationRuntime<_>, mode| {
        assert!(runtime.change_output_mode(mode));
        runtime.chosen_mode_message().unwrap()
    };
    assert_eq!(choose(&mut runtime, "business"), "Listening · Business");
    assert_eq!(choose(&mut runtime, "standard"), "Listening · As spoken");
    // Only the choice is named, not every recording without a mode.
    assert_eq!(runtime.listening_message().as_deref(), Some("Listening…"));

    runtime.change_translation(&AppSettings {
        dictation_translation_enabled: true,
        dictation_translation_language: TranscriptionLanguage::En,
        ..Default::default()
    });
    assert_eq!(
        choose(&mut runtime, "standard"),
        "Listening · As spoken, to English"
    );
    runtime.mark_slot_start_failed(operation_id, MicrophoneSlot::Primary, "gone".into());
    assert_eq!(
        choose(&mut runtime, "standard"),
        "Listening · Secondary mic only · As spoken, to English"
    );
    assert_eq!(
        choose(&mut runtime, "business"),
        "Listening · Secondary mic only · Business, to English"
    );
}

#[test]
fn translation_chosen_while_recording_applies_to_that_recording() {
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    let chosen = AppSettings {
        dictation_translation_enabled: true,
        dictation_translation_language: TranscriptionLanguage::En,
        ..Default::default()
    };
    assert!(!runtime.change_translation(&chosen));
    assert_eq!(runtime.listening_message(), None);
    runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
    runtime
        .begin_recording(
            AppSettings::default(),
            Utc::now(),
            [MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
        )
        .unwrap();
    assert_eq!(runtime.listening_message().as_deref(), Some("Listening…"));
    assert!(runtime.change_translation(&chosen));
    assert_eq!(
        runtime.listening_message().as_deref(),
        Some("Listening · To English")
    );
    let operation_id = runtime.current_operation_id().unwrap();
    runtime.mark_slot_start_failed(operation_id, MicrophoneSlot::Secondary, "gone".into());
    assert_eq!(
        runtime.listening_message().as_deref(),
        Some("Listening · Primary mic only, to English")
    );
    runtime.handle_shortcut_event(DictationShortcutEvent::Released);
    let recorded = runtime.stop_recording().unwrap();
    assert!(recorded.settings.dictation_translation_enabled);
    assert!(!runtime.change_translation(&chosen));
}

#[test]
fn a_failed_dictation_names_its_cause_and_never_shows_the_words_of_a_provider() {
    let cloud = |category| {
        DictationFailure::from(&TranscriptionError::Failure(TranscriptionFailure {
            provider: Some("OpenAI"),
            http_status: Some(500),
            provider_code: None,
            safe_message: "OpenAI said something long".into(),
            category,
        }))
    };
    for (failure, bubble) in [
        (
            DictationFailure::microphone("Primary: Wired is not connected".into()),
            "Microphone not connected",
        ),
        (
            DictationFailure::microphone(format!("Primary: {}", LiveCaptureError::NoInputDevice)),
            "Microphone not connected",
        ),
        (
            DictationFailure::microphone(format!(
                "Primary: {}",
                cpal::StreamError::DeviceNotAvailable
            )),
            "Microphone not connected",
        ),
        (
            DictationFailure::microphone("Primary: cpal error: busy".into()),
            "Microphone did not start",
        ),
        (
            DictationFailure::saving("disk full".into()),
            "Could not save the recording",
        ),
        (
            DictationFailure::typing("Could not type Dictation text: busy".into()),
            "Could not type · saved in Transcripts",
        ),
        (
            cloud(FailureCategory::Authentication),
            "API key missing or rejected",
        ),
        (
            cloud(FailureCategory::Transport),
            "No connection to the provider",
        ),
        (
            cloud(FailureCategory::Provider),
            "The provider reported an error",
        ),
        (
            DictationFailure::from(&TranscriptionError::ModelMissing("m.bin".into())),
            "Model not downloaded",
        ),
        (
            DictationFailure::from(&TranscriptionError::Engine("boom".into())),
            "Transcription failed",
        ),
    ] {
        assert_eq!(failure.bubble, bubble);
        let notice = failure.window_notice().expect("a full sentence");
        assert!(notice.contains(&failure.error), "{notice}");
        assert!(notice.ends_with('.') && !notice.contains(".."), "{notice}");
    }
    let silent = DictationFailure::no_speech();
    assert_eq!(silent.bubble, "No speech detected");
    assert_eq!(silent.window_notice(), None);
    assert_eq!(
        DictationFailure::microphone("Primary: Wired is not connected.".into())
            .window_notice()
            .as_deref(),
        Some(
            "Nothing was recorded. Primary: Wired is not connected. Check the microphone in Settings › Audio."
        )
    );
}

#[test]
fn the_next_dictation_can_start_right_after_a_failure() {
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    let hold = DictationHotkeyMode::Hold;
    for _ in 0..2 {
        assert_eq!(
            runtime.handle_hotkey_event(DictationShortcutEvent::Pressed, hold),
            DictationAction::StartRecording
        );
        runtime
            .begin_recording(
                AppSettings::default(),
                Utc::now(),
                [MicrophoneSlot::Primary],
            )
            .unwrap();
        runtime.handle_hotkey_event(DictationShortcutEvent::Released, hold);
        let operation_id = runtime.current_operation_id().unwrap();
        assert!(runtime.fail_if_active(operation_id));
        assert!(!runtime.fail_if_active(operation_id));
    }
}

/// -90 dBFS, the noise of a microphone in a quiet room.
const QUIET_ROOM: f32 = 0.000_03;

fn start_scripted_recording(
    runtime: &mut DictationRuntime<ScriptedDictationInput>,
    prefix: &str,
) -> (u64, String, InputControl) {
    let leveling = VoiceAwareMicrophoneProcessor::new(16_000, VoiceLevelingPolicy::new(true));
    start_scripted_recording_with(runtime, prefix, AppSettings::default(), leveling)
}

fn start_scripted_recording_with(
    runtime: &mut DictationRuntime<ScriptedDictationInput>,
    prefix: &str,
    settings: AppSettings,
    processor: impl AudioFrameProcessor + 'static,
) -> (u64, String, InputControl) {
    let name = unique_input_id(prefix);
    let control = register_input_script(&name, Vec::new(), None);
    let recorded = control.recorded.clone();
    let id = runtime
        .start_recording_with_processor(
            settings,
            dictation_input(MicrophoneSlot::Primary, &name, &name),
            config(&name, 16_000),
            processor,
            move |frame| {
                recorded.fetch_add(frame.samples.len(), Ordering::SeqCst);
            },
        )
        .unwrap();
    (id, name, control)
}

#[test]
fn a_microphone_without_any_sound_is_named_until_the_first_sound() {
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
    let (id, name, microphone) = start_scripted_recording(&mut runtime, "Muted headset");
    let listening = Some("Listening…".to_string());
    let no_sound = Some(format!("Listening · No sound from {name}"));

    microphone.hear(0.0, 2);
    assert!(!runtime.poll_silence(id));
    assert_eq!(runtime.listening_message(), listening);
    microphone.hear(0.0, 1);
    assert!(runtime.poll_silence(id));
    assert_eq!(runtime.listening_message(), no_sound);
    // A mode that is chosen meanwhile is confirmed all the same.
    assert_eq!(
        runtime.chosen_mode_message().as_deref(),
        Some("Listening · As spoken")
    );
    microphone.hear(0.0, 1);
    assert!(!runtime.poll_silence(id));
    assert!(!runtime.poll_silence(id + 1));

    microphone.hear(QUIET_ROOM, 1);
    assert!(runtime.poll_silence(id));
    assert_eq!(runtime.listening_message(), listening);
    // The microphone works, so a later silence is the user's own.
    microphone.hear(0.0, 10);
    assert!(!runtime.poll_silence(id));
    assert_eq!(runtime.listening_message(), listening);

    // The next recording is judged on its own.
    runtime.cancel_active();
    runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
    let (id, _, microphone) = start_scripted_recording(&mut runtime, "Muted headset");
    microphone.hear(0.0, 3);
    assert!(runtime.poll_silence(id));
}

#[test]
fn a_quiet_room_is_not_a_silent_microphone() {
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
    let (id, _, microphone) = start_scripted_recording(&mut runtime, "Desk microphone");
    for _ in 0..10 {
        microphone.hear(QUIET_ROOM, 1);
        assert!(!runtime.poll_silence(id));
    }
    runtime.handle_shortcut_event(DictationShortcutEvent::Released);
    let recording = runtime.stop_recording().unwrap().recording;
    assert_eq!(
        recording.failure_without_speech().bubble,
        "No speech detected"
    );
}

#[test]
fn a_recording_without_any_sound_blames_the_microphone() {
    let recording = |level: f32, seconds: i64, labels: &[&str]| DictationRecording {
        samples: vec![level; seconds as usize * 16_000],
        sample_rate: 16_000,
        started_at: chrono::DateTime::UNIX_EPOCH,
        ended_at: chrono::DateTime::UNIX_EPOCH + chrono::Duration::seconds(seconds),
        microphone_inputs: labels
            .iter()
            .map(|label| dictation_input(MicrophoneSlot::Primary, "id", label))
            .collect(),
    };
    let silent = recording(0.0, 2, &["AirPods Pro"]).failure_without_speech();
    assert_eq!(silent.bubble, "No sound from AirPods Pro");
    assert_eq!(
        silent.window_notice().as_deref(),
        Some(
            "No sound from AirPods Pro. Check that it is not muted, or choose another microphone in Settings › Audio."
        )
    );
    assert_eq!(
        recording(0.0, 2, &["Desk", "Lapel"])
            .failure_without_speech()
            .bubble,
        "No sound from Desk + Lapel"
    );
    // A tap on the shortcut can end before a microphone delivers anything.
    for (level, seconds, labels) in [
        (0.0, 0, &["AirPods Pro"][..]),
        (QUIET_ROOM, 2, &["AirPods Pro"]),
        (0.0, 2, &[]),
    ] {
        let failure = recording(level, seconds, labels).failure_without_speech();
        assert_eq!(failure, DictationFailure::no_speech());
    }
}

fn dictation_input(slot: MicrophoneSlot, id: &str, label: &str) -> DictationMicrophoneInput {
    DictationMicrophoneInput {
        slot,
        device: CaptureMicrophoneEntry {
            id: id.to_string(),
            label: label.to_string(),
            core_audio_uid: None,
        },
    }
}

fn dual_settings() -> AppSettings {
    AppSettings {
        capture_microphones: vec![
            dictation_input(MicrophoneSlot::Primary, "primary", "Wired").device,
            dictation_input(MicrophoneSlot::Secondary, "secondary", "Wireless").device,
        ],
        ..AppSettings::default()
    }
}

fn frame(samples: Vec<f32>, duration_ms: u64, captured_at_ms: i64) -> AudioFrame {
    AudioFrame {
        samples,
        duration_ms,
        captured_at: Utc
            .timestamp_millis_opt(captured_at_ms)
            .single()
            .expect("timestamp"),
    }
}

fn flatten_samples(frames: Vec<AudioFrame>) -> Vec<f32> {
    frames.into_iter().flat_map(|frame| frame.samples).collect()
}

fn primary_dictation_mix_session(target_rate: u32) -> DictationMixSession {
    let mut session = DictationMixSession::new(
        chrono::DateTime::<Utc>::UNIX_EPOCH,
        target_rate,
        [MicrophoneSlot::Primary],
    );
    session.mark_started(dictation_input(MicrophoneSlot::Primary, "primary", "Wired"));
    session
}

fn dual_dictation_mix_session() -> DictationMixSession {
    let mut session = DictationMixSession::new(
        chrono::DateTime::<Utc>::UNIX_EPOCH,
        1_000,
        [MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
    );
    session.mark_started(dictation_input(MicrophoneSlot::Primary, "primary", "Wired"));
    session.mark_started(dictation_input(
        MicrophoneSlot::Secondary,
        "secondary",
        "Wireless",
    ));
    session
}

fn push_dictation_pair(
    session: &mut DictationMixSession,
    chunk: i64,
    primary: f32,
    secondary: f32,
) -> Vec<f32> {
    let end = chunk * 100;
    let mut output = flatten_samples(session.push_frame(
        MicrophoneSlot::Primary,
        1_000,
        frame(vec![primary; 100], 100, end),
    ));
    output.extend(flatten_samples(session.push_frame(
        MicrophoneSlot::Secondary,
        1_000,
        frame(vec![secondary; 100], 100, end),
    )));
    output
}

#[test]
fn dictation_mix_session_switches_to_the_sustained_cleaner_microphone() {
    let mut session = dual_dictation_mix_session();
    let mut output = Vec::new();
    for chunk in 1..=4 {
        output.extend(push_dictation_pair(&mut session, chunk, 0.36, 0.08));
    }
    for chunk in 5..=11 {
        output.extend(push_dictation_pair(&mut session, chunk, 0.08, 0.36));
    }
    output.extend(flatten_samples(session.finish()));

    let tail = &output[output.len() - 20..];
    assert!(tail.iter().copied().sum::<f32>() / tail.len() as f32 > 0.34);
    assert!(session.finish().is_empty(), "finish must be idempotent");
}

#[test]
fn dictation_mix_session_continues_after_one_slot_fails() {
    let mut session = dual_dictation_mix_session();
    session.push_frame(
        MicrophoneSlot::Primary,
        1_000,
        frame(vec![0.6; 100], 100, 100),
    );
    let drained = session.mark_failed(
        MicrophoneSlot::Secondary,
        "secondary disconnected".to_string(),
    );

    assert_eq!(flatten_samples(drained), vec![0.6; 100]);
    assert_eq!(session.active_slots(), vec![MicrophoneSlot::Primary]);
}

#[test]
fn dictation_mix_session_resamples_each_slot_to_the_target_rate() {
    let mut session = primary_dictation_mix_session(16_000);
    let output = session.push_frame(
        MicrophoneSlot::Primary,
        48_000,
        frame(vec![0.2; 4_800], 100, 100),
    );
    assert_eq!(flatten_samples(output).len(), 1_600);
}

#[test]
fn dictation_mix_session_orders_actual_inputs_by_slot() {
    let mut session = DictationMixSession::new(
        chrono::DateTime::<Utc>::UNIX_EPOCH,
        1_000,
        [MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
    );
    session.mark_started(dictation_input(
        MicrophoneSlot::Secondary,
        "secondary",
        "Wireless",
    ));
    session.mark_started(dictation_input(MicrophoneSlot::Primary, "primary", "Wired"));

    assert_eq!(
        session
            .started_inputs()
            .iter()
            .map(|input| input.device.id.as_str())
            .collect::<Vec<_>>(),
        vec!["primary", "secondary"],
    );
}

#[test]
fn dictation_mix_session_rejects_a_clipped_secondary() {
    let mut session = dual_dictation_mix_session();
    let mut output = Vec::new();
    for chunk in 1..=8 {
        let end = chunk * 100;
        output.extend(flatten_samples(
            session.push_frame(
                MicrophoneSlot::Primary,
                1_000,
                frame(
                    (0..100)
                        .map(|index| if index % 2 == 0 { 0.32 } else { -0.32 })
                        .collect(),
                    100,
                    end,
                ),
            ),
        ));
        output.extend(flatten_samples(
            session.push_frame(
                MicrophoneSlot::Secondary,
                1_000,
                frame(
                    (0..100)
                        .map(|index| if index % 2 == 0 { 1.0 } else { -1.0 })
                        .collect(),
                    100,
                    end,
                ),
            ),
        ));
    }
    output.extend(flatten_samples(session.finish()));
    let tail_peak = output[output.len() - 200..]
        .iter()
        .fold(0.0_f32, |peak, sample| peak.max(sample.abs()));
    assert!(tail_peak < 0.4);
}

#[test]
fn dictation_mix_session_orders_failures_and_exhausts_active_slots() {
    let mut session = dual_dictation_mix_session();
    session.mark_failed(
        MicrophoneSlot::Secondary,
        "secondary disconnected".to_string(),
    );
    session.mark_failed(MicrophoneSlot::Primary, "primary disconnected".to_string());

    assert!(session.active_slots().is_empty());
    assert_eq!(
        session
            .failures()
            .into_iter()
            .map(|failure| (failure.slot, failure.error))
            .collect::<Vec<_>>(),
        vec![
            (MicrophoneSlot::Primary, "primary disconnected".to_string()),
            (
                MicrophoneSlot::Secondary,
                "secondary disconnected".to_string(),
            ),
        ],
    );
}

impl AudioFrameProcessor for ScalingProcessor {
    fn process(&mut self, mut frame: AudioFrame) -> Vec<AudioFrame> {
        for sample in &mut frame.samples {
            *sample *= self.0;
        }
        vec![frame]
    }

    fn reset(&mut self) {}
}

#[derive(Default)]
struct ScriptedDictationInput;

type FrameHandler = Arc<dyn Fn(AudioFrame) + Send + Sync>;

struct InputScript {
    frames: Vec<AudioFrame>,
    start_error: Option<String>,
    runtime_error: Arc<Mutex<Option<String>>>,
    on_frame: Arc<Mutex<Option<FrameHandler>>>,
}

static INPUT_SCRIPTS: OnceLock<Mutex<HashMap<String, InputScript>>> = OnceLock::new();
static NEXT_INPUT_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Clone)]
struct InputControl {
    runtime_error: Arc<Mutex<Option<String>>>,
    on_frame: Arc<Mutex<Option<FrameHandler>>>,
    heard_ms: Arc<AtomicI64>,
    recorded: Arc<AtomicUsize>,
}

impl InputControl {
    fn hear(&self, level: f32, seconds: i64) {
        let on_frame = self.on_frame.lock().unwrap().clone().expect("started");
        for _ in 0..seconds {
            let end = self.heard_ms.fetch_add(1_000, Ordering::Relaxed) + 1_000;
            let samples = (0..16_000).map(|n| if n % 2 == 0 { level } else { -level });
            let recorded = self.recorded.load(Ordering::SeqCst);
            on_frame(frame(samples.collect(), 1_000, end));
            // A worker thread levels the voice.
            let deadline = Instant::now() + Duration::from_secs(5);
            while self.recorded.load(Ordering::SeqCst) < recorded + 16_000 {
                assert!(Instant::now() < deadline, "the frame was not recorded");
                std::thread::yield_now();
            }
        }
    }

    fn fail(&self, error: &str) {
        *self.runtime_error.lock().expect("runtime error") = Some(error.to_string());
    }
}

struct ScriptedStream {
    runtime_error: Arc<Mutex<Option<String>>>,
}

impl AudioStreamHandle for ScriptedStream {
    fn runtime_error(&self) -> Option<String> {
        self.runtime_error.lock().ok()?.clone()
    }
}

fn unique_input_id(prefix: &str) -> String {
    format!("{prefix}-{}", NEXT_INPUT_ID.fetch_add(1, Ordering::Relaxed))
}

fn config(device_id: &str, sample_rate: u32) -> AudioInputConfig {
    AudioInputConfig {
        device_id: device_id.to_string(),
        sample_rate: Some(sample_rate),
        label_hint: Some(device_id.to_string()),
        core_audio_uid: None,
    }
}

fn register_input_script(
    device_id: &str,
    frames: Vec<AudioFrame>,
    start_error: Option<&str>,
) -> InputControl {
    let runtime_error = Arc::new(Mutex::new(None));
    let on_frame = Arc::new(Mutex::new(None));
    INPUT_SCRIPTS
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .expect("input scripts")
        .insert(
            device_id.to_string(),
            InputScript {
                frames,
                start_error: start_error.map(str::to_string),
                runtime_error: runtime_error.clone(),
                on_frame: on_frame.clone(),
            },
        );
    InputControl {
        runtime_error,
        on_frame,
        heard_ms: Arc::new(AtomicI64::new(Utc::now().timestamp_millis())),
        recorded: Arc::default(),
    }
}

#[derive(Clone)]
struct OrderedFakeTranscriber {
    events: Arc<Mutex<Vec<String>>>,
    text: String,
}

impl Transcriber for OrderedFakeTranscriber {
    fn transcribe(&self, _request: TranscriptionRequest<'_>) -> Result<String, TranscriptionError> {
        self.events
            .lock()
            .expect("events")
            .push("transcribed".to_string());
        Ok(self.text.clone())
    }
}

#[derive(Clone)]
struct FakeTranscriber {
    request: Arc<Mutex<Option<(PathBuf, String, TranscriptionLanguage)>>>,
    text: String,
}

struct UsageTranscriber;

impl Transcriber for UsageTranscriber {
    fn transcribe(&self, _request: TranscriptionRequest<'_>) -> Result<String, TranscriptionError> {
        unreachable!("execution path should preserve usage metadata")
    }

    fn transcribe_execution(
        &self,
        request: TranscriptionRequest<'_>,
    ) -> Result<TranscriptionExecution, TranscriptionError> {
        assert_eq!(
            request.language_hints,
            &[TranscriptionLanguage::En, TranscriptionLanguage::Ko]
        );
        Ok(TranscriptionExecution {
            text: "wake note".to_string(),
            speaker_turns: Vec::new(),
            requested_model_id: request.model_id.to_string(),
            effective_model_id: request.model_id.to_string(),
            fallback_from_model_id: None,
            usage: Some(TranscriptionUsage {
                provider: Some("OpenAI".to_string()),
                audio_duration_ms: 1_000,
                provider_cost_usd: Some(0.0001),
            }),
            issue: None,
        })
    }
}

impl Transcriber for FakeTranscriber {
    fn transcribe(&self, request: TranscriptionRequest<'_>) -> Result<String, TranscriptionError> {
        *self.request.lock().expect("request lock") = Some((
            request.audio_path.to_path_buf(),
            request.model_id.to_string(),
            request.language,
        ));
        Ok(self.text.clone())
    }
}

impl AudioInputBackend for ScriptedDictationInput {
    fn start(
        &mut self,
        config: AudioInputConfig,
        on_frame: FrameHandler,
    ) -> Result<Box<dyn AudioStreamHandle>, LiveCaptureError> {
        let mut script = INPUT_SCRIPTS
            .get_or_init(|| Mutex::new(HashMap::new()))
            .lock()
            .map_err(|error| LiveCaptureError::Cpal(error.to_string()))?
            .remove(&config.device_id)
            .ok_or_else(|| {
                LiveCaptureError::Cpal(format!(
                    "missing scripted Dictation input {}",
                    config.device_id
                ))
            })?;
        if let Some(error) = script.start_error.take() {
            return Err(LiveCaptureError::Cpal(error));
        }
        for frame in script.frames.drain(..) {
            on_frame(frame);
        }
        *script.on_frame.lock().unwrap() = Some(on_frame);
        Ok(Box::new(ScriptedStream {
            runtime_error: script.runtime_error,
        }))
    }
}

#[test]
fn shortcut_validation_accepts_requested_combinations_and_single_keys() {
    assert_eq!(
        validate_dictation_shortcut("  Ctrl+Alt+D  ").expect("valid shortcut"),
        "ctrl+alt+d"
    );
    assert_eq!(
        validate_dictation_shortcut("F8").expect("function key"),
        "f8"
    );
    assert_eq!(
        validate_dictation_shortcut(" Shift + Control ").expect("modifier chord"),
        "ctrl+shift"
    );
    for (shortcut, normalized) in [
        ("Control+V", "ctrl+v"),
        ("Option+Command", "alt+cmd"),
        ("Shift+Z", "shift+z"),
        ("Z", "z"),
        ("Space", "space"),
        ("LeftControl", "leftctrl"),
    ] {
        assert_eq!(
            validate_dictation_shortcut(shortcut).as_deref(),
            Ok(normalized),
            "{shortcut} should be supported"
        );
    }
}

#[test]
fn shortcut_validation_rejects_unsafe_or_ambiguous_combinations() {
    for shortcut in ["", "ctrl", "fn+space", "ctrl+a+b", "ctrl++d"] {
        assert!(
            validate_dictation_shortcut(shortcut).is_err(),
            "{shortcut:?} should be rejected"
        );
    }
}

#[test]
fn modifier_shortcut_emits_one_press_and_release_per_exact_cycle() {
    assert!(
        modifier_shortcut("alt+d")
            .expect("valid keyed shortcut")
            .is_none()
    );
    let chord = modifier_shortcut("ctrl+shift")
        .expect("valid shortcut")
        .expect("modifier shortcut");
    let mut runtime = ModifierShortcutRuntime::default();
    runtime.register(chord).expect("shortcut registers");

    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, false, false, false)),
        None
    );
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, false, true, false)),
        Some(DictationShortcutEvent::Pressed)
    );
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, false, true, false)),
        None
    );
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, true, true, false)),
        Some(DictationShortcutEvent::Released)
    );
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, false, true, false)),
        None
    );
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, false, false, false)),
        None
    );
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, false, true, false)),
        Some(DictationShortcutEvent::Pressed)
    );
}

#[test]
fn physical_modifier_shortcut_emits_edges_only_for_the_selected_side() {
    let shortcut = modifier_shortcut("LeftControl")
        .expect("valid physical shortcut")
        .expect("native shortcut");
    assert_eq!(shortcut.canonical_string().as_deref(), Some("leftctrl"));
    let mut runtime = ModifierShortcutRuntime::default();
    runtime.register(shortcut).expect("shortcut registers");

    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(false, false, false, false)),
        None
    );
    assert_eq!(
        runtime.handle_modifiers(shortcut),
        Some(DictationShortcutEvent::Pressed)
    );
    assert_eq!(runtime.handle_modifiers(shortcut), None);
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::Physical(
            wakenote::dictation::PhysicalModifierKey::RightControl,
        )),
        Some(DictationShortcutEvent::Released)
    );
    assert_eq!(runtime.handle_modifiers(shortcut), None);
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(false, false, false, false)),
        None
    );
    assert_eq!(
        runtime.handle_modifiers(shortcut),
        Some(DictationShortcutEvent::Pressed)
    );
}

#[test]
fn modifier_shortcut_requires_an_exact_chord_and_rearms_after_required_release() {
    let chord = modifier_shortcut("ctrl+shift")
        .expect("valid shortcut")
        .expect("modifier shortcut");
    let mut runtime = ModifierShortcutRuntime::default();
    runtime.register(chord).expect("shortcut registers");

    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, true, false, false)),
        None
    );
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, true, true, false)),
        None
    );
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, false, true, false)),
        None
    );
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(false, false, true, false)),
        None
    );
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, false, true, false)),
        Some(DictationShortcutEvent::Pressed)
    );

    runtime.unregister(chord);
    assert_eq!(
        runtime.handle_modifiers(ModifierShortcut::new(true, false, true, false)),
        None
    );
}

#[test]
fn modifier_shortcut_serializes_supported_chords_in_canonical_order() {
    assert_eq!(
        ModifierShortcut::new(true, false, true, false).canonical_string(),
        Some("ctrl+shift".to_string())
    );
    assert_eq!(
        ModifierShortcut::new(true, true, true, true).canonical_string(),
        Some("ctrl+alt+shift+cmd".to_string())
    );
    assert_eq!(
        ModifierShortcut::new(true, false, false, false).canonical_string(),
        None
    );
}

#[test]
fn backend_parses_every_main_key_emitted_by_the_frontend_capture_helper() {
    let mut main_keys = (b'a'..=b'z')
        .map(|value| char::from(value).to_string())
        .chain((b'0'..=b'9').map(|value| char::from(value).to_string()))
        .chain((1..=24).map(|value| format!("f{value}")))
        .collect::<Vec<_>>();
    main_keys.extend(
        [
            "space",
            "enter",
            "tab",
            "backspace",
            "delete",
            "arrowup",
            "arrowdown",
            "arrowleft",
            "arrowright",
            "home",
            "end",
            "pageup",
            "pagedown",
        ]
        .map(str::to_string),
    );

    for main_key in main_keys {
        let function_key = main_key
            .strip_prefix('f')
            .and_then(|value| value.parse::<u8>().ok())
            .is_some_and(|value| (1..=24).contains(&value));
        let shortcut = if function_key {
            main_key.clone()
        } else {
            format!("alt+{main_key}")
        };
        assert_eq!(
            validate_dictation_shortcut(&shortcut).as_deref(),
            Ok(shortcut.as_str()),
            "{shortcut} should parse"
        );
    }
}

#[test]
fn hold_to_talk_stops_only_on_release() {
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();

    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::StartRecording
    );
    assert_eq!(runtime.stage(), DictationStage::Recording);
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::Ignore
    );
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Released),
        DictationAction::StopAndTranscribe
    );
    assert_eq!(runtime.stage(), DictationStage::Transcribing);
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Released),
        DictationAction::Ignore
    );
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::Ignore,
        "the microphone is still being closed"
    );

    runtime.finish();
    assert_eq!(runtime.stage(), DictationStage::Idle);
}

#[test]
fn dictation_records_processed_microphone_samples() {
    let device_id = unique_input_id("processed");
    register_input_script(
        &device_id,
        vec![AudioFrame {
            samples: vec![0.2, -0.2],
            duration_ms: 10,
            captured_at: Utc::now(),
        }],
        None,
    );
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::StartRecording
    );
    runtime
        .start_recording_with_processor(
            AppSettings::default(),
            dictation_input(MicrophoneSlot::Primary, &device_id, "Fake microphone"),
            config(&device_id, 16_000),
            ScalingProcessor(2.0),
            |_| {},
        )
        .expect("processed dictation starts");
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Released),
        DictationAction::StopAndTranscribe
    );

    assert_eq!(
        runtime
            .stop_recording()
            .expect("recording stops")
            .recording
            .samples,
        vec![0.4, -0.4]
    );
}

#[test]
fn cancelling_recording_releases_capture_and_allows_the_next_dictation() {
    let first_device_id = unique_input_id("cancel-first");
    register_input_script(&first_device_id, Vec::new(), None);
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::StartRecording
    );
    let first_id = runtime
        .start_recording(config(&first_device_id, 16_000))
        .expect("first capture starts");

    assert!(runtime.cancel_active());
    assert_eq!(runtime.stage(), DictationStage::Idle);
    assert!(!runtime.is_operation_active(first_id));

    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::StartRecording
    );
    let second_device_id = unique_input_id("cancel-second");
    register_input_script(&second_device_id, Vec::new(), None);
    let second_id = runtime
        .start_recording(config(&second_device_id, 16_000))
        .expect("second capture starts");
    assert!(second_id > first_id);
}

#[test]
fn cancelling_transcription_invalidates_late_completion() {
    let device_id = unique_input_id("cancel-transcription");
    register_input_script(&device_id, Vec::new(), None);
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
    let operation_id = runtime
        .start_recording(config(&device_id, 16_000))
        .expect("capture starts");
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Released),
        DictationAction::StopAndTranscribe
    );
    runtime.stop_recording().expect("capture stops");

    assert!(runtime.is_operation_active(operation_id));
    assert!(runtime.cancel_active());
    assert!(!runtime.finish_if_active(operation_id));
    assert_eq!(runtime.stage(), DictationStage::Idle);
}

const SPEECH: f32 = 0.2;

/// Holds the shortcut while the microphone hears `level`.
fn hold_and_hear(
    runtime: &mut DictationRuntime<ScriptedDictationInput>,
    settings: AppSettings,
    level: f32,
    seconds: i64,
) -> u64 {
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::StartRecording
    );
    let (id, _, microphone) =
        start_scripted_recording_with(runtime, "hold-and-hear", settings, ScalingProcessor(1.0));
    microphone.hear(level, seconds);
    id
}

fn let_go(runtime: &mut DictationRuntime<ScriptedDictationInput>) {
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Released),
        DictationAction::StopAndTranscribe
    );
    runtime.stop_recording().expect("capture stops");
}

#[test]
fn only_a_long_recording_with_speech_is_kept_when_canceled() {
    let discarding = AppSettings {
        discard_transcript_audio: true,
        ..AppSettings::default()
    };
    let recording = |level: f32, seconds: usize| DictationRecording {
        samples: vec![level; seconds * 16_000],
        sample_rate: 16_000,
        started_at: chrono::DateTime::UNIX_EPOCH,
        ended_at: chrono::DateTime::UNIX_EPOCH,
        microphone_inputs: Vec::new(),
    };
    let settings = AppSettings::default();
    assert!(recording(SPEECH, 30).is_kept_when_canceled(&settings));
    assert!(!recording(SPEECH, 29).is_kept_when_canceled(&settings));
    assert!(!recording(0.0, 60).is_kept_when_canceled(&settings));
    assert!(!recording(SPEECH, 60).is_kept_when_canceled(&discarding));
}

#[test]
fn cancelling_hands_over_a_recording_that_is_kept() {
    let settings = AppSettings::default();
    for (seconds, kept) in [(31, true), (1, false)] {
        let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
        hold_and_hear(&mut runtime, settings.clone(), SPEECH, seconds);
        let canceled = runtime.cancel().expect("a recording to cancel");
        assert_eq!(canceled.is_kept(), kept, "{seconds} s");
        match canceled {
            CanceledDictation::Recorded(result) if kept => {
                assert!(result.recording.samples.len() >= 30 * 16_000);
            }
            CanceledDictation::Ended { .. } if !kept => {}
            other => panic!("{other:?}"),
        }
        assert_eq!(runtime.stage(), DictationStage::Idle);
        assert_eq!(runtime.cancel(), None);

        // The same while it is transcribed: the worker still archives it.
        let id = hold_and_hear(&mut runtime, settings.clone(), SPEECH, seconds);
        let_go(&mut runtime);
        assert_eq!(runtime.cancel(), Some(CanceledDictation::Ended { kept }));
        let archive = RecordedChunk::from_audio_path("/recordings/late.wav");
        assert!(
            !runtime.archived(id, archive),
            "the worker takes care of it"
        );
        assert!(!runtime.claim_result(id));
    }
}

#[test]
fn cancelling_a_transcription_hands_over_its_archive_until_the_text_is_there() {
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    let archive = RecordedChunk::from_audio_path("/recordings/dictation.wav");
    let id = hold_and_hear(&mut runtime, AppSettings::default(), SPEECH, 31);
    let_go(&mut runtime);
    assert!(runtime.archived(id, archive.clone()));
    let Some(CanceledDictation::Archived(canceled)) = runtime.cancel() else {
        panic!("the archive is ready");
    };
    assert!(canceled.kept);
    assert_eq!(canceled.archive, archive);

    // From here on the recording has its transcript, or its failed job.
    let id = hold_and_hear(&mut runtime, AppSettings::default(), SPEECH, 31);
    let_go(&mut runtime);
    assert!(runtime.archived(id, archive));
    assert!(runtime.claim_result(id));
    assert_eq!(
        runtime.cancel(),
        Some(CanceledDictation::Ended { kept: false })
    );
}

/// Presses the shortcut and opens the microphone.
fn begin(runtime: &mut DictationRuntime<ScriptedDictationInput>, mode: DictationHotkeyMode) -> u64 {
    assert_eq!(
        runtime.handle_hotkey_event(DictationShortcutEvent::Pressed, mode),
        DictationAction::StartRecording
    );
    if mode == DictationHotkeyMode::Toggle {
        runtime.handle_hotkey_event(DictationShortcutEvent::Released, mode);
    }
    let settings = AppSettings::default();
    start_scripted_recording_with(runtime, "speak-again", settings, ScalingProcessor(1.0)).0
}

/// Ends the recording with the shortcut that began it.
fn end(runtime: &mut DictationRuntime<ScriptedDictationInput>, mode: DictationHotkeyMode) {
    let event = if mode == DictationHotkeyMode::Toggle {
        DictationShortcutEvent::Pressed
    } else {
        DictationShortcutEvent::Released
    };
    assert_eq!(
        runtime.handle_hotkey_event(event, mode),
        DictationAction::StopAndTranscribe
    );
    if mode == DictationHotkeyMode::Toggle {
        runtime.handle_hotkey_event(DictationShortcutEvent::Released, mode);
    }
    runtime.stop_recording().expect("capture stops");
}

#[test]
fn the_next_dictation_starts_while_the_last_one_is_transcribed() {
    use DictationHotkeyMode::*;
    use DictationShortcutEvent::*;
    for (first_mode, second_mode) in [
        (Hold, Hold),
        (Toggle, Toggle),
        (Enhanced, Hold),
        (Hold, Toggle),
        (Toggle, Enhanced),
    ] {
        // The first text is typed while the second is still being spoken.
        let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
        let first = begin(&mut runtime, first_mode);
        end(&mut runtime, first_mode);
        assert!(runtime.is_turn(first));
        let second = begin(&mut runtime, second_mode);
        assert_eq!(runtime.current_operation_id(), Some(second));
        assert!(runtime.is_operation_active(first));
        assert!(runtime.claim_result(first));
        assert!(runtime.finish_if_active(first));
        assert_eq!(runtime.stage(), DictationStage::Recording);
        assert_eq!(runtime.current_operation_id(), Some(second));
        assert!(runtime.listening_message().is_some());
        end(&mut runtime, second_mode);
        assert!(runtime.is_turn(second));
        assert!(runtime.finish_if_active(second));
        assert_eq!(runtime.stage(), DictationStage::Idle);

        // The second is spoken before the first text is there.
        let first = begin(&mut runtime, first_mode);
        end(&mut runtime, first_mode);
        let second = begin(&mut runtime, second_mode);
        end(&mut runtime, second_mode);
        assert!(!runtime.is_turn(second), "texts come in spoken order");
        assert!(runtime.is_turn(first));
        // With two open, there is no third.
        for mode in [Hold, Toggle, Enhanced] {
            for event in [Pressed, Released] {
                assert_eq!(
                    runtime.handle_hotkey_event(event, mode),
                    DictationAction::Ignore
                );
            }
        }
        assert!(runtime.finish_if_active(first));
        assert_eq!(runtime.stage(), DictationStage::Transcribing);
        assert!(runtime.is_turn(second));
        // With one open, there is again.
        let third = begin(&mut runtime, first_mode);
        assert!(runtime.is_operation_active(second));
        assert!(runtime.finish_if_active(second));
        assert!(runtime.finish_if_active(third));
        assert_eq!(runtime.stage(), DictationStage::Idle);
        assert!(!runtime.finish_if_active(first));
    }
}

#[test]
fn a_failure_ends_only_its_own_dictation() {
    use DictationHotkeyMode::Hold;
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    let first = begin(&mut runtime, Hold);
    end(&mut runtime, Hold);
    let second = begin(&mut runtime, Hold);
    assert!(runtime.fail_if_active(first));
    assert_eq!(runtime.stage(), DictationStage::Recording);
    end(&mut runtime, Hold);
    assert!(runtime.finish_if_active(second));

    // The microphone of the second does not start, so the first goes on.
    let first = begin(&mut runtime, Hold);
    end(&mut runtime, Hold);
    assert_eq!(
        runtime.handle_hotkey_event(DictationShortcutEvent::Pressed, Hold),
        DictationAction::StartRecording
    );
    runtime.fail();
    assert_eq!(runtime.stage(), DictationStage::Transcribing);
    assert_eq!(runtime.current_operation_id(), Some(first));
    assert_eq!(
        runtime.handle_hotkey_event(DictationShortcutEvent::Released, Hold),
        DictationAction::PlayStopCue
    );
    assert!(runtime.claim_result(first));
    assert!(runtime.finish_if_active(first));
    assert_eq!(runtime.stage(), DictationStage::Idle);
}

#[test]
fn a_message_about_the_last_dictation_waits_until_the_next_was_spoken() {
    use DictationHotkeyMode::Hold;
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    let first = begin(&mut runtime, Hold);
    end(&mut runtime, Hold);
    assert!(!runtime.postpone_message("shown at once"));
    begin(&mut runtime, Hold);
    assert!(runtime.fail_if_active(first));
    assert!(runtime.postpone_message("The first failed"));
    assert_eq!(runtime.take_postponed_message(), None);
    end(&mut runtime, Hold);
    assert_eq!(
        runtime.take_postponed_message().as_deref(),
        Some("The first failed")
    );
    assert_eq!(runtime.take_postponed_message(), None);
}

#[test]
fn cancelling_ends_only_the_newest_dictation() {
    use DictationHotkeyMode::{Hold, Toggle};
    let dropped = Some(CanceledDictation::Ended { kept: false });
    for spoken in [false, true] {
        let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
        let first = begin(&mut runtime, Hold);
        end(&mut runtime, Hold);
        assert!(runtime.archived(first, RecordedChunk::from_audio_path("/recordings/1.wav")));
        let second = begin(&mut runtime, Toggle);
        if spoken {
            end(&mut runtime, Toggle);
        }
        assert_eq!(runtime.cancel(), dropped);
        assert!(!runtime.is_operation_active(second));
        assert!(!runtime.claim_result(second));
        assert!(runtime.is_operation_active(first));
        assert!(runtime.is_turn(first));
        assert_eq!(runtime.stage(), DictationStage::Transcribing);

        // The next press starts again, and the next cancel is for that one.
        let third = begin(&mut runtime, Toggle);
        assert_eq!(runtime.cancel(), dropped);
        assert!(!runtime.is_operation_active(third));
        assert!(matches!(
            runtime.cancel(),
            Some(CanceledDictation::Archived(_))
        ));
        assert_eq!(runtime.stage(), DictationStage::Idle);
        assert_eq!(runtime.cancel(), None);
    }
}

#[test]
fn quitting_saves_the_dictation_that_is_spoken_while_another_is_transcribed() {
    use DictationHotkeyMode::Hold;
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    let first = begin(&mut runtime, Hold);
    end(&mut runtime, Hold);
    let second = begin(&mut runtime, Hold);
    let newest = runtime.current_operation_id().unwrap();
    let recording = runtime.stop_if_recording(newest).unwrap().unwrap();
    assert_eq!(recording.operation_id, second);
    assert!(runtime.is_operation_active(first));
}

#[test]
fn text_waits_while_the_keys_of_the_next_recording_are_down() {
    use DictationHotkeyMode::{Hold, Toggle};
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    begin(&mut runtime, Hold);
    assert!(runtime.is_held_open());
    end(&mut runtime, Hold);
    assert!(!runtime.is_held_open());
    begin(&mut runtime, Toggle);
    assert!(!runtime.is_held_open(), "a toggle recording does not wait");
    runtime.cancel();
    assert!(!runtime.is_held_open());
}

#[test]
fn a_failed_dictation_can_be_retried_in_activity() {
    let failure = DictationFailure::from(&TranscriptionError::Engine("boom".into()));
    let issue = failure.activity_issue().expect("a failed job");
    assert_eq!(issue.message, "boom");
    let notice = failure.window_notice().unwrap();
    assert!(notice.ends_with(" Retry it in Activity."), "{notice}");
    assert_eq!(
        DictationFailure::from(&TranscriptionError::ModelMissing("/models/a.bin".into()))
            .window_notice()
            .as_deref(),
        Some(
            "The dictation was not transcribed. The model is not downloaded. Retry it in Activity."
        )
    );
    assert_eq!(
        DictationFailure::saving_text("disk full".into())
            .activity_issue()
            .map(|issue| issue.code),
        Some(QueueIssueCode::LocalIo)
    );

    let nothing_heard =
        DictationFailure::from(&TranscriptionError::Failure(TranscriptionFailure {
            provider: None,
            http_status: None,
            provider_code: None,
            safe_message: "OpenAI returned no text".into(),
            category: FailureCategory::EmptyTranscript,
        }));
    for failure in [
        nothing_heard,
        DictationFailure::no_speech(),
        DictationFailure::microphone("busy".into()),
        // Without a file there is nothing to retry, and with a transcript
        // nothing is missing.
        DictationFailure::saving("disk full".into()),
        DictationFailure::typing("busy".into()),
    ] {
        assert_eq!(failure.activity_issue(), None, "{}", failure.bubble);
        let notice = failure.window_notice().unwrap_or_default();
        assert!(!notice.contains("Activity"), "{notice}");
    }
}

#[test]
fn ended_dictations_wait_in_activity_until_they_are_retried() {
    for audio_format in [AudioFormat::Wav, AudioFormat::Mp3] {
        let tmp = tempfile::tempdir().unwrap();
        let settings = AppSettings {
            save_root: tmp.path().to_string_lossy().into_owned(),
            audio_format,
            ..AppSettings::default()
        };
        let archive = |minute: i64| {
            let started_at = Utc::now() + chrono::Duration::minutes(minute);
            let recording = DictationRecording {
                samples: vec![0.1; 16_000],
                sample_rate: 16_000,
                started_at,
                ended_at: started_at + chrono::Duration::seconds(1),
                microphone_inputs: vec![dictation_input(MicrophoneSlot::Primary, "id", "Mic")],
            };
            archive_dictation_recording(&recording, &settings, "1").unwrap()
        };
        let data = tmp.path().join("data");
        let mut backend = AppBackend::load_from_dir(&data).unwrap();
        let failure = DictationFailure::from(&TranscriptionError::Engine("boom".into()));
        let failed = archive(0);
        let canceled = archive(1);
        for _ in 0..2 {
            backend.add_ended_recording(
                &failed.audio_path,
                "whisper-small",
                failure.activity_issue().unwrap(),
            );
            backend.add_ended_recording(
                &canceled.audio_path,
                "whisper-small",
                DictationFailure::canceled(),
            );
        }

        let mut restored = AppBackend::load_from_dir(&data).unwrap();
        let jobs = restored.queue_snapshot().jobs;
        assert_eq!(
            jobs.iter()
                .map(|job| (&job.audio_path, job.status, job.is_read))
                .collect::<Vec<_>>(),
            [
                (&failed.audio_path, QueueJobStatus::Failed, false),
                (&canceled.audio_path, QueueJobStatus::Cancelled, true),
            ]
        );
        for job in jobs {
            assert_eq!(
                job.activity_kind,
                wakenote::queue::QueueActivityKind::Dictation
            );
            assert_eq!(job.model_id, "whisper-small");
            assert!(job.issue.unwrap().occurred_at.is_some());
            let jobs = restored.retry_job(job.id).unwrap().jobs;
            let retried = jobs.iter().find(|other| other.id == job.id).unwrap();
            assert_eq!(retried.status, QueueJobStatus::Pending);
        }
    }
}

#[test]
fn hold_to_talk_plays_stop_cue_after_capture_start_failure() {
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();

    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::StartRecording
    );
    runtime.fail();
    assert_eq!(runtime.stage(), DictationStage::Idle);

    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Released),
        DictationAction::PlayStopCue
    );
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Released),
        DictationAction::Ignore
    );
}

#[test]
fn dedicated_capture_collects_frames_until_stopped() {
    let frame = AudioFrame {
        samples: vec![0.25; 16_000],
        duration_ms: 1_000,
        captured_at: Utc::now(),
    };
    let device_id = unique_input_id("dedicated");
    register_input_script(&device_id, vec![frame], None);
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::StartRecording
    );

    let recording_id = runtime
        .start_recording(config(&device_id, 16_000))
        .expect("capture starts");
    assert!(recording_id > 0);

    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Released),
        DictationAction::StopAndTranscribe
    );
    let recording = runtime.stop_recording().expect("capture stops").recording;
    assert_eq!(recording.sample_rate, 16_000);
    assert_eq!(recording.samples, vec![0.25; 16_000]);
}

#[test]
fn dictation_capture_forwards_each_frame_for_global_feedback() {
    let observed = Arc::new(Mutex::new(Vec::new()));
    let observed_for_callback = observed.clone();
    let device_id = unique_input_id("feedback");
    register_input_script(
        &device_id,
        vec![AudioFrame {
            samples: vec![0.25; 16_000],
            duration_ms: 1_000,
            captured_at: Utc::now(),
        }],
        None,
    );
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
    runtime
        .start_recording_with_frame_handler(config(&device_id, 16_000), move |frame| {
            observed_for_callback
                .lock()
                .expect("observed")
                .push(frame.samples.len());
        })
        .expect("capture starts");
    runtime.handle_shortcut_event(DictationShortcutEvent::Released);
    runtime.stop_recording().expect("capture stops");

    assert_eq!(*observed.lock().expect("observed"), vec![16_000]);
}

#[test]
fn transcription_audio_is_resampled_and_low_signal_is_skipped() {
    let audible = vec![0.1; 48_000];
    let prepared = prepare_dictation_audio(&audible, 48_000)
        .expect("valid sample rate")
        .expect("audible recording");
    assert_eq!(prepared.len(), 16_000);

    let quiet = vec![0.0; 48_000];
    assert_eq!(
        prepare_dictation_audio(&quiet, 48_000).expect("valid sample rate"),
        None
    );
    assert!(prepare_dictation_audio(&audible, 0).is_err());
}

#[test]
fn shortcut_registration_change_tracks_enable_replace_and_disable() {
    assert_eq!(
        shortcut_registration_change(false, "alt+space", true, "ctrl+alt+d"),
        ShortcutRegistrationChange::Register("ctrl+alt+d".to_string())
    );
    assert_eq!(
        shortcut_registration_change(true, "alt+space", true, "ctrl+alt+d"),
        ShortcutRegistrationChange::Replace {
            previous: "alt+space".to_string(),
            next: "ctrl+alt+d".to_string(),
        }
    );
    assert_eq!(
        shortcut_registration_change(true, "ctrl+alt+d", false, "ctrl+alt+d"),
        ShortcutRegistrationChange::Unregister("ctrl+alt+d".to_string())
    );
    assert_eq!(
        shortcut_registration_change(true, "ctrl+alt+d", true, "ctrl+alt+d"),
        ShortcutRegistrationChange::Unchanged
    );
}

#[test]
fn automatic_stop_only_finishes_the_matching_recording() {
    let frame = AudioFrame {
        samples: vec![0.25; 16_000],
        duration_ms: 1_000,
        captured_at: Utc::now(),
    };
    let device_id = unique_input_id("automatic-stop");
    register_input_script(&device_id, vec![frame], None);
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::StartRecording
    );
    let recording_id = runtime
        .start_recording(config(&device_id, 16_000))
        .expect("capture starts");

    assert_eq!(runtime.stop_if_recording(recording_id + 1), None);
    assert_eq!(runtime.stage(), DictationStage::Recording);

    let recording = runtime
        .stop_if_recording(recording_id)
        .expect("matching recording stops")
        .expect("capture result");
    assert_eq!(recording.recording.samples.len(), 16_000);
    assert_eq!(runtime.stage(), DictationStage::Transcribing);
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Released),
        DictationAction::Ignore
    );
}

#[test]
fn dictation_runtime_returns_one_recording_from_two_priority_slots() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let primary_id = unique_input_id("dual-primary");
    let secondary_id = unique_input_id("dual-secondary");
    register_input_script(
        &primary_id,
        vec![frame(vec![0.36; 48_000], 1_000, 1_000)],
        None,
    );
    register_input_script(
        &secondary_id,
        vec![frame(vec![0.08; 44_100], 1_000, 1_000)],
        None,
    );
    let mut settings = dual_settings();
    settings.save_root = tmp.path().to_string_lossy().into_owned();
    settings.audio_format = AudioFormat::Wav;
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Pressed),
        DictationAction::StartRecording,
    );
    let operation_id = runtime
        .begin_recording(
            settings,
            chrono::DateTime::<Utc>::UNIX_EPOCH,
            [MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
        )
        .expect("begin recording");
    runtime
        .start_slot_with_processor(
            operation_id,
            dictation_input(MicrophoneSlot::Primary, &primary_id, "Wired"),
            config(&primary_id, 48_000),
            ScalingProcessor(1.0),
            |_| {},
        )
        .expect("Primary starts");
    runtime
        .start_slot_with_processor(
            operation_id,
            dictation_input(MicrophoneSlot::Secondary, &secondary_id, "Wireless"),
            config(&secondary_id, 44_100),
            ScalingProcessor(1.0),
            |_| {},
        )
        .expect("Secondary starts");

    runtime.handle_shortcut_event(DictationShortcutEvent::Released);
    let result = runtime.stop_recording().expect("one completed capture");

    assert_eq!(result.operation_id, operation_id);
    assert_eq!(result.recording.sample_rate, 16_000);
    assert_eq!(result.recording.microphone_inputs.len(), 2);
    assert_eq!(result.settings.capture_microphones.len(), 2);

    let archived = archive_dictation_recording(&result.recording, &result.settings, "0.260809.1")
        .expect("one archive");
    assert!(archived.audio_path.exists());

    let events = Arc::new(Mutex::new(Vec::new()));
    let sink_events = events.clone();
    let outcome = transcribe_and_type_dictation_recording(
        &result.recording,
        "whisper-medium",
        TranscriptionLanguage::Auto,
        true,
        &DictionaryContext::default(),
        OrderedFakeTranscriber {
            events: events.clone(),
            text: "one transcript".to_string(),
        },
        move |text| {
            sink_events
                .lock()
                .expect("events")
                .push(format!("typed:{text}"));
            Ok(())
        },
    )
    .expect("operation succeeds");

    assert_eq!(
        outcome,
        DictationProcessOutcome::Typed("one transcript".to_string())
    );
    assert_eq!(
        *events.lock().expect("events"),
        vec![
            "transcribed".to_string(),
            "typed:one transcript".to_string()
        ]
    );
}

#[test]
fn dictation_runtime_allows_only_secondary_to_start() {
    let primary_id = unique_input_id("failed-primary");
    let secondary_id = unique_input_id("surviving-secondary");
    register_input_script(&primary_id, Vec::new(), Some("Primary disconnected"));
    register_input_script(&secondary_id, Vec::new(), None);
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
    let operation_id = runtime
        .begin_recording(
            dual_settings(),
            chrono::DateTime::<Utc>::UNIX_EPOCH,
            [MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
        )
        .expect("begin recording");

    assert!(
        runtime
            .start_slot_with_processor(
                operation_id,
                dictation_input(MicrophoneSlot::Primary, &primary_id, "Wired"),
                config(&primary_id, 48_000),
                ScalingProcessor(1.0),
                |_| {},
            )
            .is_err()
    );
    assert!(runtime.mark_slot_start_failed(
        operation_id,
        MicrophoneSlot::Primary,
        "Primary disconnected".to_string(),
    ));
    runtime
        .start_slot_with_processor(
            operation_id,
            dictation_input(MicrophoneSlot::Secondary, &secondary_id, "Wireless"),
            config(&secondary_id, 48_000),
            ScalingProcessor(1.0),
            |_| {},
        )
        .expect("Secondary starts");

    assert_eq!(
        runtime.active_slots(operation_id),
        vec![MicrophoneSlot::Secondary]
    );
}

#[test]
fn dictation_runtime_claims_a_capture_result_once() {
    let device_id = unique_input_id("claim-once");
    register_input_script(&device_id, Vec::new(), None);
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
    let operation_id = runtime
        .begin_recording(
            AppSettings::default(),
            chrono::DateTime::<Utc>::UNIX_EPOCH,
            [MicrophoneSlot::Primary],
        )
        .expect("begin recording");
    runtime
        .start_slot_with_processor(
            operation_id,
            dictation_input(MicrophoneSlot::Primary, &device_id, "Wired"),
            config(&device_id, 48_000),
            ScalingProcessor(1.0),
            |_| {},
        )
        .expect("Primary starts");

    assert!(runtime.stop_if_recording(operation_id).is_some());
    assert!(runtime.stop_if_recording(operation_id).is_none());
    assert!(runtime.is_operation_active(operation_id));
}

#[test]
fn dictation_runtime_reports_degraded_then_exhausted_health() {
    let primary_id = unique_input_id("health-primary");
    let secondary_id = unique_input_id("health-secondary");
    let primary_control = register_input_script(&primary_id, Vec::new(), None);
    let secondary_control = register_input_script(&secondary_id, Vec::new(), None);
    let mut runtime = DictationRuntime::<ScriptedDictationInput>::default();
    runtime.handle_shortcut_event(DictationShortcutEvent::Pressed);
    let operation_id = runtime
        .begin_recording(
            dual_settings(),
            chrono::DateTime::<Utc>::UNIX_EPOCH,
            [MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
        )
        .expect("begin recording");
    for (slot, device_id, label) in [
        (MicrophoneSlot::Primary, primary_id.as_str(), "Wired"),
        (MicrophoneSlot::Secondary, secondary_id.as_str(), "Wireless"),
    ] {
        runtime
            .start_slot_with_processor(
                operation_id,
                dictation_input(slot, device_id, label),
                config(device_id, 48_000),
                ScalingProcessor(1.0),
                |_| {},
            )
            .expect("slot starts");
    }

    secondary_control.fail("secondary disconnected");
    let first = runtime
        .poll_capture_health(operation_id)
        .expect("health result");
    assert!(matches!(first, DictationCaptureHealth::Degraded { .. }));
    primary_control.fail("primary disconnected");
    let second = runtime
        .poll_capture_health(operation_id)
        .expect("health result");
    assert!(matches!(second, DictationCaptureHealth::Exhausted(_)));
    assert!(runtime.poll_capture_health(operation_id).is_none());
    assert_eq!(
        runtime.handle_shortcut_event(DictationShortcutEvent::Released),
        DictationAction::Ignore,
        "health exhaustion must disarm the duplicate stop cue",
    );
}

#[test]
fn dictation_transcription_uses_ephemeral_16khz_wav_and_requested_language() {
    let started_at = Utc::now();
    let request = Arc::new(Mutex::new(None));
    let transcriber = FakeTranscriber {
        request: request.clone(),
        text: "  hello world  ".to_string(),
    };
    let recording = wakenote::dictation::DictationRecording {
        samples: vec![0.1; 48_000],
        sample_rate: 48_000,
        started_at,
        ended_at: started_at + chrono::Duration::seconds(1),
        microphone_inputs: vec![dictation_input(MicrophoneSlot::Primary, "primary", "Wired")],
    };

    let text = transcribe_dictation_recording(
        &recording,
        "whisper-medium",
        TranscriptionLanguage::Auto,
        true,
        &DictionaryContext::default(),
        transcriber,
    )
    .expect("transcription succeeds");
    assert_eq!(text.as_deref(), Some("  hello world  "));

    let (audio_path, model_id, language) = request
        .lock()
        .expect("request lock")
        .clone()
        .expect("request");
    assert_eq!(model_id, "whisper-medium");
    assert_eq!(language, TranscriptionLanguage::Auto);
    assert_eq!(
        audio_path.extension().and_then(|value| value.to_str()),
        Some("wav")
    );
    assert!(
        !audio_path.exists(),
        "temporary dictation audio should be removed"
    );
}

#[test]
fn dictation_transcription_preserves_usage_while_applying_the_dictionary() {
    let started_at = Utc::now();
    let dictionary = DictionaryContext::compile(
        true,
        &[DictionaryEntry {
            id: "wake".into(),
            term: "WakeNote".into(),
            aliases: vec!["wake note".into()],
            enabled: true,
        }],
    );
    let recording = DictationRecording {
        samples: vec![0.1; 16_000],
        sample_rate: 16_000,
        started_at,
        ended_at: started_at + chrono::Duration::seconds(1),
        microphone_inputs: vec![dictation_input(MicrophoneSlot::Primary, "primary", "Wired")],
    };

    let execution = transcribe_dictation_recording_execution(
        &recording,
        "openai-gpt-transcribe",
        TranscriptionLanguage::Auto,
        &[TranscriptionLanguage::En, TranscriptionLanguage::Ko],
        true,
        &dictionary,
        UsageTranscriber,
    )
    .expect("transcription succeeds")
    .expect("speech result");

    assert_eq!(execution.text, "WakeNote");
    assert_eq!(execution.usage.expect("usage").audio_duration_ms, 1_000);
}

#[test]
fn dictation_transcription_suppression_flag_controls_hallucination_artifacts() {
    let started_at = Utc::now();
    let recording = DictationRecording {
        samples: vec![0.1; 16_000],
        sample_rate: 16_000,
        started_at,
        ended_at: started_at + chrono::Duration::seconds(1),
        microphone_inputs: vec![dictation_input(MicrophoneSlot::Primary, "primary", "Wired")],
    };

    for (suppress, expected) in [(true, None), (false, Some("시청해주셔서 감사합니다"))]
    {
        let transcriber = OrderedFakeTranscriber {
            events: Arc::new(Mutex::new(Vec::new())),
            text: "시청해주셔서 감사합니다".into(),
        };

        let text = transcribe_dictation_recording_execution(
            &recording,
            "openai-gpt-transcribe",
            TranscriptionLanguage::Auto,
            &[TranscriptionLanguage::Ko],
            suppress,
            &DictionaryContext::default(),
            transcriber,
        )
        .expect("transcription succeeds")
        .map(|execution| execution.text);

        assert_eq!(
            text.as_deref(),
            expected,
            "suppress_low_confidence_transcripts={suppress}"
        );
    }
}

#[test]
fn dictation_types_only_after_transcription_returns() {
    let started_at = Utc::now();
    let events = Arc::new(Mutex::new(Vec::new()));
    let transcriber = OrderedFakeTranscriber {
        events: events.clone(),
        text: "  hello  ".to_string(),
    };
    let sink_events = events.clone();
    let recording = DictationRecording {
        samples: vec![0.1; 48_000],
        sample_rate: 48_000,
        started_at,
        ended_at: started_at + chrono::Duration::seconds(1),
        microphone_inputs: vec![dictation_input(MicrophoneSlot::Primary, "primary", "Wired")],
    };

    let outcome = transcribe_and_type_dictation_recording(
        &recording,
        "whisper-medium",
        TranscriptionLanguage::Auto,
        true,
        &DictionaryContext::default(),
        transcriber,
        move |text| {
            sink_events
                .lock()
                .expect("events")
                .push(format!("typed:{text}"));
            Ok(())
        },
    )
    .expect("operation succeeds");

    assert_eq!(
        outcome,
        DictationProcessOutcome::Typed("  hello  ".to_string())
    );
    assert_eq!(
        *events.lock().expect("events"),
        vec!["transcribed".to_string(), "typed:  hello  ".to_string()]
    );
}

#[test]
fn quiet_dictation_never_calls_the_text_sink() {
    let started_at = Utc::now();
    let transcriber = OrderedFakeTranscriber {
        events: Arc::new(Mutex::new(Vec::new())),
        text: "unused".to_string(),
    };
    let recording = DictationRecording {
        samples: vec![0.0; 48_000],
        sample_rate: 48_000,
        started_at,
        ended_at: started_at + chrono::Duration::seconds(1),
        microphone_inputs: vec![dictation_input(MicrophoneSlot::Primary, "primary", "Wired")],
    };

    let outcome = transcribe_and_type_dictation_recording(
        &recording,
        "whisper-medium",
        TranscriptionLanguage::Auto,
        true,
        &DictionaryContext::default(),
        transcriber,
        |_| panic!("quiet audio must not type"),
    )
    .expect("quiet recording is handled");

    assert_eq!(outcome, DictationProcessOutcome::NoSpeech);
}

#[test]
fn dictation_archive_persists_audio_and_recoverable_transcript_metadata() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let started_at = Utc::now();
    let recording = DictationRecording {
        samples: vec![0.1; 16_000],
        sample_rate: 16_000,
        started_at,
        ended_at: started_at + chrono::Duration::seconds(1),
        microphone_inputs: vec![dictation_input(
            MicrophoneSlot::Primary,
            "input-0-boya-cm40",
            "BOYA CM40",
        )],
    };
    let settings = AppSettings {
        save_root: tmp.path().to_string_lossy().into_owned(),
        audio_format: AudioFormat::Wav,
        selected_model: "qwen3-asr-0.6b".to_string(),
        dictation_model: "whisper-small".to_string(),
        ..AppSettings::default()
    };

    let chunk = archive_dictation_recording(&recording, &settings, "0.260730.1")
        .expect("dictation archive");

    assert!(chunk.audio_path.exists());
    assert!(
        chunk
            .audio_path
            .file_stem()
            .and_then(|value| value.to_str())
            .is_some_and(|stem| stem.ends_with("-dictation"))
    );
    let metadata_bytes = std::fs::read(&chunk.metadata_path).expect("metadata");
    let metadata_json: serde_json::Value =
        serde_json::from_slice(&metadata_bytes).expect("valid metadata JSON");
    assert_eq!(metadata_json["source"], "microphone");
    assert_eq!(metadata_json["source_label"], "dictation");
    let metadata: ChunkMetadata = serde_json::from_slice(&metadata_bytes).expect("valid metadata");
    assert_eq!(metadata.source, ChunkSource::Microphone);
    assert_eq!(metadata.source_label.as_deref(), Some("dictation"));
    assert_eq!(metadata.device_id, "input-0-boya-cm40");
    assert_eq!(metadata.device_name, "BOYA CM40");
    assert_eq!(metadata.microphone_inputs.len(), 1);
    assert_eq!(metadata.model_id, "whisper-small");
    assert_eq!(metadata.transcription_status, TranscriptionStatus::Queued);
    assert_eq!(metadata.started_at, recording.started_at);
    assert_eq!(metadata.ended_at, recording.ended_at);
}

#[test]
fn dictation_archive_persists_only_started_microphones_in_slot_order() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let started_at = Utc::now();
    let recording = DictationRecording {
        samples: vec![0.1; 16_000],
        sample_rate: 16_000,
        started_at,
        ended_at: started_at + chrono::Duration::seconds(1),
        microphone_inputs: vec![
            dictation_input(MicrophoneSlot::Secondary, "secondary", "Wireless"),
            dictation_input(MicrophoneSlot::Primary, "primary", "Wired"),
        ],
    };
    let settings = AppSettings {
        save_root: tmp.path().to_string_lossy().into_owned(),
        audio_format: AudioFormat::Wav,
        capture_microphones: vec![
            dictation_input(MicrophoneSlot::Primary, "primary", "Wired").device,
            dictation_input(MicrophoneSlot::Secondary, "secondary", "Wireless").device,
        ],
        ..AppSettings::default()
    };

    let chunk = archive_dictation_recording(&recording, &settings, "0.260809.1")
        .expect("dictation archive");
    let metadata: ChunkMetadata =
        serde_json::from_slice(&std::fs::read(chunk.metadata_path).expect("metadata"))
            .expect("valid metadata");

    assert_eq!(metadata.source_label.as_deref(), Some("dictation"));
    assert_eq!(metadata.microphone_slot, None);
    assert_eq!(metadata.device_id, "primary+secondary");
    assert_eq!(metadata.device_name, "Wired + Wireless");
    assert_eq!(
        metadata
            .microphone_inputs
            .iter()
            .map(|entry| entry.id.as_str())
            .collect::<Vec<_>>(),
        vec!["primary", "secondary"],
    );
}

#[test]
fn dictation_settings_candidate_rejects_invalid_shortcuts_before_apply() {
    let previous = AppSettings::default();
    assert!(
        candidate_dictation_settings(
            &previous,
            &SettingsPatch {
                dictation_enabled: Some(true),
                dictation_shortcut: Some("   ".to_string()),
                ..Default::default()
            },
        )
        .is_err()
    );
    assert!(!previous.dictation_enabled);
    assert_eq!(previous.dictation_shortcut, "ctrl+shift");

    let candidate = candidate_dictation_settings(
        &previous,
        &SettingsPatch {
            dictation_enabled: Some(true),
            dictation_shortcut: Some(" Ctrl + Alt + D ".to_string()),
            ..Default::default()
        },
    )
    .expect("valid candidate");
    assert!(candidate.dictation_enabled);
    assert_eq!(candidate.dictation_shortcut, "ctrl+alt+d");
}
