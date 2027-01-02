use std::{
    path::PathBuf,
    time::{Duration, Instant},
};

use chrono::TimeZone;
use wakenote::audio::input_devices_from_labels;
use wakenote::cloud_transcription::EndpointKind;
use wakenote::commands::{
    AppBackend, AppMode, LiveTranscriptEvent, MainWindowCloseAction, TrayState,
    audio_playback_content_type, format_tray_level, live_preview_model_id,
    main_window_close_action, microphone_devices_from_input_devices,
    open_containing_folder_request, reveal_save_folder_request, tray_icon_image_for_presentation,
    tray_level_color, tray_level_replaces_icon, tray_level_title, tray_menu_presentation,
    tray_presentation_for_state, tray_runtime_presentation, validate_audio_playback_file,
    with_live_runtime_warning, with_runtime_warning,
};
use wakenote::debug_log;
use wakenote::dictation::DictationStage;
use wakenote::live_capture::AudioFrame;
use wakenote::meeting::{MeetingStatus, list_meetings, meeting_detail};
use wakenote::models::{ModelStatus, ModelStore, default_model_registry};
use wakenote::queue::{QueueIssueCode, QueueJobIssue, QueueJobStatus};
use wakenote::recorder::{ChunkMetadata, ChunkSource, TranscriptionStatus};
use wakenote::settings::{
    AppLanguage, AppSettings, AudioFormat, CaptureMicrophoneEntry, FloatingOverlayPosition,
    MicrophoneSlot, SettingsPatch, TranscriptionLanguage, TranscriptionOptions,
};
use wakenote::transcription::{
    Transcriber, TranscriptionError, TranscriptionJobOutcome, TranscriptionRequest,
};

fn epoch_local_path_parts() -> (String, String) {
    let local = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH.with_timezone(&chrono::Local);
    (
        local.format("%Y%m%d").to_string(),
        local.format("%y%m%d-%H%M%S").to_string(),
    )
}

#[test]
fn failed_settings_save_keeps_previous_prompt_and_retry_persists() {
    let tmp = tempfile::tempdir().unwrap();
    let mut backend = AppBackend::load_from_dir(tmp.path()).unwrap();
    let original = backend.settings().llm_summary_prompt_template;
    std::fs::create_dir(tmp.path().join("settings.json")).unwrap();
    let patch = SettingsPatch {
        llm_summary_prompt_template: Some("My edited prompt".into()),
        ..Default::default()
    };
    assert!(backend.try_update_settings(patch.clone()).is_err());
    assert_eq!(backend.settings().llm_summary_prompt_template, original);
    std::fs::remove_dir(tmp.path().join("settings.json")).unwrap();
    backend.try_update_settings(patch).unwrap();
    let restored = AppBackend::load_from_dir(tmp.path()).unwrap();
    assert_eq!(
        restored.settings().llm_summary_prompt_template,
        "My edited prompt"
    );
}

#[test]
fn live_preview_model_prefers_speed_then_accuracy_then_id_without_mutating_final_identity() {
    let mut registry = default_model_registry();
    let mut selected = registry.remove("qwen3-asr-1.7b").expect("selected model");
    selected.status = ModelStatus::Ready;
    let mut alpha = registry.remove("whisper-small").expect("whisper small");
    alpha.id = "whisper-alpha".to_string();
    alpha.display_name = "Whisper Alpha".to_string();
    alpha.speed_score = 9;
    alpha.accuracy_score = 8;
    alpha.status = ModelStatus::Ready;
    let mut beta = alpha.clone();
    beta.id = "whisper-beta".to_string();
    beta.display_name = "Whisper Beta".to_string();
    let mut accurate = alpha.clone();
    accurate.id = "whisper-accurate".to_string();
    accurate.display_name = "Whisper Accurate".to_string();
    accurate.accuracy_score = 9;
    let models = vec![selected, beta, alpha, accurate];
    let settings = wakenote::settings::AppSettings {
        selected_model: "qwen3-asr-1.7b".to_string(),
        ..Default::default()
    };

    assert_eq!(
        live_preview_model_id(&settings, &models, "/tmp/missing-model-directory"),
        Some("whisper-accurate".to_string())
    );
    assert_eq!(settings.selected_model, "qwen3-asr-1.7b");

    let tied = models
        .into_iter()
        .filter(|model| model.id != "whisper-accurate")
        .collect::<Vec<_>>();
    assert_eq!(
        live_preview_model_id(&settings, &tied, "/tmp/missing-model-directory"),
        Some("whisper-alpha".to_string())
    );
}

#[test]
fn live_preview_model_accepts_each_ready_cloud_realtime_model() {
    let registry = default_model_registry();
    for model_id in ["openai-gpt-live-transcribe", "soniox-realtime-v5"] {
        let mut model = registry.get(model_id).expect("realtime model").clone();
        model.status = ModelStatus::Ready;
        let settings = wakenote::settings::AppSettings {
            selected_model: model_id.to_string(),
            ..Default::default()
        };

        assert_eq!(
            live_preview_model_id(&settings, &[model], "/tmp/missing-model-directory"),
            Some(model_id.to_string())
        );
    }
}

#[derive(Clone)]
struct StaticTranscriber {
    expected_language: TranscriptionLanguage,
    expected_language_hints: Vec<TranscriptionLanguage>,
}

impl Default for StaticTranscriber {
    fn default() -> Self {
        Self {
            expected_language: TranscriptionLanguage::Ko,
            expected_language_hints: vec![TranscriptionLanguage::En, TranscriptionLanguage::Ko],
        }
    }
}

impl Transcriber for StaticTranscriber {
    fn transcribe(&self, request: TranscriptionRequest<'_>) -> Result<String, TranscriptionError> {
        assert_eq!(request.model_id, "whisper-medium");
        assert_eq!(request.language, self.expected_language);
        assert_eq!(request.language_hints, self.expected_language_hints);
        assert!(request.audio_path.exists());
        Ok("queued transcript".to_string())
    }
}

#[test]
fn audio_playback_accepts_recording_formats_only() {
    assert_eq!(
        audio_playback_content_type(&PathBuf::from("/tmp/recording.m4a")),
        Some("audio/mp4")
    );
    assert_eq!(
        audio_playback_content_type(&PathBuf::from("/tmp/recording.wav")),
        Some("audio/wav")
    );
    assert_eq!(
        audio_playback_content_type(&PathBuf::from("/tmp/recording.mp3")),
        Some("audio/mpeg")
    );
    assert_eq!(
        audio_playback_content_type(&PathBuf::from("/tmp/transcript.txt")),
        None
    );
}

#[test]
fn audio_playback_rejects_empty_recordings() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("empty.m4a");
    std::fs::write(&audio_path, []).expect("empty audio");

    let error = validate_audio_playback_file(&audio_path).expect_err("empty audio is invalid");

    assert!(error.contains("empty"));
}

#[cfg(unix)]
#[test]
fn audio_playback_rejects_unreadable_recordings() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("locked.m4a");
    std::fs::write(&audio_path, b"audio").expect("audio");

    let mut permissions = std::fs::metadata(&audio_path)
        .expect("metadata")
        .permissions();
    permissions.set_mode(0o000);
    std::fs::set_permissions(&audio_path, permissions).expect("lock audio");

    let error = validate_audio_playback_file(&audio_path).expect_err("unreadable audio is invalid");

    let mut restore = std::fs::metadata(&audio_path)
        .expect("metadata after validation")
        .permissions();
    restore.set_mode(0o600);
    std::fs::set_permissions(&audio_path, restore).expect("restore audio");

    assert!(error.contains("read"));
}

fn wav_settings_patch(save_root: &std::path::Path) -> SettingsPatch {
    SettingsPatch {
        save_root: Some(save_root.to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        transcription_enabled: Some(true),
        ..SettingsPatch::default()
    }
}

fn write_ready_local_model(model_directory: &std::path::Path, model_id: &str) {
    std::fs::create_dir_all(model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        format!(
            r#"[
          {{
            "id": "{model_id}",
            "display_name": "Ready Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }}
        ]"#
        ),
    )
    .expect("registry json");
    std::fs::write(
        model_directory.join(format!("{model_id}.bin")),
        b"ready model",
    )
    .expect("ready model");
}

fn write_ready_local_models(model_directory: &std::path::Path, model_ids: &[&str]) {
    std::fs::create_dir_all(model_directory).expect("model dir");
    let registry = model_ids
        .iter()
        .map(|model_id| {
            format!(
                r#"{{
            "id": "{model_id}",
            "display_name": "Ready Local {model_id}",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }}"#
            )
        })
        .collect::<Vec<_>>()
        .join(",");
    std::fs::write(
        model_directory.join("model-registry.json"),
        format!("[{registry}]"),
    )
    .expect("registry json");
    for model_id in model_ids {
        std::fs::write(
            model_directory.join(format!("{model_id}.bin")),
            b"ready model",
        )
        .expect("ready model");
    }
}

fn write_transcript_sidecar(save_root: &std::path::Path, relative_path: &str, text: &str) {
    let path = save_root.join(relative_path);
    std::fs::create_dir_all(path.parent().expect("sidecar parent")).expect("sidecar dir");
    std::fs::write(path, text).expect("sidecar text");
}

#[test]
fn backend_derives_four_product_modes_from_independent_toggles() {
    let mut backend = AppBackend::default();

    assert_eq!(
        backend.app_status().mode,
        AppMode::RecordingAndTranscription
    );
    assert_eq!(backend.app_status().tray_state, TrayState::Idle);
    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");
    assert_eq!(backend.app_status().tray_state, TrayState::Listening);

    backend.update_settings(SettingsPatch {
        transcription_enabled: Some(false),
        ..SettingsPatch::default()
    });
    assert_eq!(backend.app_status().mode, AppMode::RecordingOnly);
    assert_eq!(backend.app_status().tray_state, TrayState::Listening);

    backend.update_settings(SettingsPatch {
        recording_enabled: Some(false),
        transcription_enabled: Some(true),
        ..SettingsPatch::default()
    });
    assert_eq!(backend.app_status().mode, AppMode::TranscriptionOnly);
    assert_eq!(backend.app_status().tray_state, TrayState::Idle);

    backend.update_settings(SettingsPatch {
        transcription_enabled: Some(false),
        ..SettingsPatch::default()
    });
    assert_eq!(backend.app_status().mode, AppMode::Paused);
    assert_eq!(backend.app_status().tray_state, TrayState::Paused);

    // pause_all overrides both enabled toggles.
    backend.update_settings(SettingsPatch {
        recording_enabled: Some(true),
        transcription_enabled: Some(true),
        pause_all: Some(true),
        ..SettingsPatch::default()
    });
    assert_eq!(backend.app_status().mode, AppMode::Paused);
    assert_eq!(backend.app_status().tray_state, TrayState::Paused);
}

#[test]
fn backend_reads_three_newest_transcript_sidecars_from_save_root() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    write_transcript_sidecar(tmp.path(), "20260509/090000.txt", "first transcript\n");
    write_transcript_sidecar(tmp.path(), "20260509/090100.txt", "second transcript\n");
    write_transcript_sidecar(tmp.path(), "20260509/090200.txt", "third transcript\n");
    write_transcript_sidecar(tmp.path(), "20260509/090300.txt", "fourth transcript\n");
    write_transcript_sidecar(tmp.path(), "20260509/090400.error.txt", "error text\n");

    let transcripts = backend.recent_transcripts(3);

    assert_eq!(
        transcripts
            .iter()
            .map(|transcript| transcript.text.as_str())
            .collect::<Vec<_>>(),
        vec!["fourth transcript", "third transcript", "second transcript"]
    );
}

#[test]
fn backend_transcript_sidecars_include_recording_metadata_for_ui_links() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    write_transcript_sidecar(tmp.path(), "20260510/010203.txt", "linked transcript\n");
    let audio_path = tmp.path().join("20260510/010203.m4a");
    std::fs::write(&audio_path, b"audio").expect("audio file");

    let transcripts = backend.recent_transcripts(1);

    assert_eq!(transcripts[0].text, "linked transcript");
    assert_eq!(
        transcripts[0]
            .audio_path
            .as_deref()
            .map(|path| path.replace('\\', "/")),
        Some(audio_path.to_string_lossy().replace('\\', "/"))
    );
    assert!(
        transcripts[0]
            .recorded_at
            .starts_with("2026-05-10T01:02:03")
    );
}

#[test]
fn recent_transcripts_copy_source_and_microphone_identity_from_metadata() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    write_transcript_sidecar(
        tmp.path(),
        "20260510/010203-youtube.txt",
        "system transcript\n",
    );
    let system_metadata = ChunkMetadata {
        model_id: "whisper-medium".into(),
        requested_model_id: None,
        effective_model_id: None,
        fallback_from_model_id: None,
        device_id: "youtube".into(),
        device_name: "Google Chrome".into(),
        sample_rate: 16_000,
        threshold_dbfs: -42.0,
        attack_ms: 100,
        release_ms: 1_000,
        pre_roll_ms: 1_000,
        lead_in_padding_ms: 300,
        post_roll_ms: 300,
        min_chunk_ms: 600,
        max_chunk_ms: 120_000,
        started_at: chrono::Utc.with_ymd_and_hms(2026, 5, 10, 1, 2, 3).unwrap(),
        ended_at: chrono::Utc.with_ymd_and_hms(2026, 5, 10, 1, 2, 4).unwrap(),
        duration_ms: 1_000,
        transcription_status: TranscriptionStatus::Completed,
        transcribed_at: None,
        transcript_text: None,
        original_transcript_text: None,
        typed: None,
        app_version: "0.1.1".into(),
        used_fallback_device: false,
        live_capture_chunk_id: None,
        source: ChunkSource::System,
        source_label: Some("youtube".into()),
        microphone_slot: None,
        microphone_inputs: Vec::new(),
    };
    let metadata_path = tmp.path().join("20260510/010203-youtube.json");
    std::fs::write(
        metadata_path,
        serde_json::to_vec(&system_metadata).expect("metadata json"),
    )
    .expect("metadata");

    write_transcript_sidecar(
        tmp.path(),
        "20260510/010203-mic-primary-wired.txt",
        "primary transcript\n",
    );
    let started_at = chrono::Utc.with_ymd_and_hms(2026, 5, 10, 1, 2, 3).unwrap();
    let microphone_metadata = ChunkMetadata {
        model_id: "whisper-medium".into(),
        requested_model_id: None,
        effective_model_id: None,
        fallback_from_model_id: None,
        device_id: "input-1-wired".into(),
        device_name: "Wired".into(),
        sample_rate: 16_000,
        threshold_dbfs: -42.0,
        attack_ms: 100,
        release_ms: 1_000,
        pre_roll_ms: 1_000,
        lead_in_padding_ms: 300,
        post_roll_ms: 300,
        min_chunk_ms: 600,
        max_chunk_ms: 120_000,
        started_at,
        ended_at: started_at + chrono::Duration::seconds(1),
        duration_ms: 1_000,
        transcription_status: TranscriptionStatus::Completed,
        transcribed_at: None,
        transcript_text: None,
        original_transcript_text: None,
        typed: None,
        app_version: "0.1.1".into(),
        used_fallback_device: false,
        live_capture_chunk_id: Some(1),
        source: ChunkSource::Microphone,
        source_label: Some("mic-primary-wired".into()),
        microphone_slot: Some(MicrophoneSlot::Primary),
        microphone_inputs: Vec::new(),
    };
    std::fs::write(
        tmp.path().join("20260510/010203-mic-primary-wired.json"),
        serde_json::to_vec(&microphone_metadata).expect("metadata json"),
    )
    .expect("metadata");

    let transcripts = backend.recent_transcripts(2);
    let find = |text: &str| {
        transcripts
            .iter()
            .find(|transcript| transcript.text == text)
            .unwrap_or_else(|| panic!("missing transcript {text:?}"))
    };

    let system = find("system transcript");
    assert_eq!(system.source, ChunkSource::System);
    assert_eq!(system.source_label.as_deref(), Some("youtube"));

    let microphone = find("primary transcript");
    assert_eq!(microphone.device_id.as_deref(), Some("input-1-wired"));
    assert_eq!(microphone.device_name.as_deref(), Some("Wired"));
    assert_eq!(microphone.microphone_slot, Some(MicrophoneSlot::Primary));
}

#[test]
fn microphone_picker_always_includes_system_default() {
    let devices =
        microphone_devices_from_input_devices("default", input_devices_from_labels(true, ["BY-V"]));

    assert_eq!(devices[0].id, "default");
    assert_eq!(devices[0].label, "System Default");
    assert!(devices[0].available);
}

#[test]
fn backend_enqueues_completed_capture_chunks_when_transcription_is_enabled() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(wav_settings_patch(tmp.path()));
    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");

    for _ in 0..5 {
        backend
            .process_audio_samples_for_test(&[0.8; 1], 100)
            .expect("speech");
    }
    for _ in 0..21 {
        backend
            .process_audio_samples_for_test(&[0.0; 1], 100)
            .expect("silence");
    }

    let (dir, stem) = epoch_local_path_parts();
    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 1);
    assert!(
        snapshot.jobs[0]
            .audio_path
            .ends_with(format!("{dir}/{stem}.wav"))
    );
}

#[test]
fn backend_merges_two_microphones_into_one_recording_and_queue_job_by_default() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        capture_microphones: Some(vec![
            CaptureMicrophoneEntry {
                id: "input-1-wired".to_string(),
                label: "Wired".to_string(),
                core_audio_uid: None,
            },
            CaptureMicrophoneEntry {
                id: "input-2-wireless".to_string(),
                label: "Wireless".to_string(),
                core_audio_uid: None,
            },
        ]),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        lead_in_padding_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        transcription_enabled: Some(true),
        ..SettingsPatch::default()
    });
    let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
    backend
        .start_capture_session_for_slot(
            MicrophoneSlot::Primary,
            10,
            base_time,
            "input-1-wired",
            "Wired",
            false,
        )
        .expect("start primary");
    backend
        .start_capture_session_for_slot(
            MicrophoneSlot::Secondary,
            10,
            base_time,
            "input-2-wireless",
            "Wireless",
            false,
        )
        .expect("start secondary");
    assert!(
        backend
            .app_status()
            .microphone_captures
            .iter()
            .all(|status| status.active)
    );

    for step in 1..=5 {
        let captured_at = base_time + chrono::Duration::milliseconds(step * 100);
        backend
            .process_audio_frame_for_slot(
                MicrophoneSlot::Primary,
                AudioFrame {
                    samples: vec![0.8],
                    duration_ms: 100,
                    captured_at,
                },
            )
            .expect("primary speech");
        backend
            .process_audio_frame_for_slot(
                MicrophoneSlot::Secondary,
                AudioFrame {
                    samples: vec![0.2],
                    duration_ms: 100,
                    captured_at,
                },
            )
            .expect("secondary speech");
    }
    for step in 6..=13 {
        let captured_at = base_time + chrono::Duration::milliseconds(step * 100);
        for slot in [MicrophoneSlot::Primary, MicrophoneSlot::Secondary] {
            backend
                .process_audio_frame_for_slot(
                    slot,
                    AudioFrame {
                        samples: vec![0.0],
                        duration_ms: 100,
                        captured_at,
                    },
                )
                .expect("silence");
        }
    }

    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 1);
    assert_eq!(snapshot.jobs.len(), 1);
    assert!(
        snapshot.jobs[0]
            .audio_path
            .to_string_lossy()
            .contains("mic-merged")
    );
    let live_events = backend.drain_live_events();
    assert_eq!(
        live_events
            .iter()
            .filter(|event| matches!(event, LiveTranscriptEvent::Started { .. }))
            .count(),
        1
    );
    assert_eq!(
        live_events
            .iter()
            .filter(|event| matches!(event, LiveTranscriptEvent::Committed { .. }))
            .count(),
        1
    );
    for event in live_events {
        match event {
            LiveTranscriptEvent::Discarded { .. } => {}
            LiveTranscriptEvent::Started {
                source_label,
                microphone_slot,
                ..
            }
            | LiveTranscriptEvent::SamplesReady {
                source_label,
                microphone_slot,
                ..
            }
            | LiveTranscriptEvent::Committed {
                source_label,
                microphone_slot,
                ..
            } => {
                assert_eq!(source_label, "Wired + Wireless");
                assert_eq!(microphone_slot, None);
            }
        }
    }
    let metadata: ChunkMetadata = serde_json::from_slice(
        &std::fs::read(snapshot.jobs[0].audio_path.with_extension("json"))
            .expect("merged metadata"),
    )
    .expect("parse merged metadata");
    assert_eq!(metadata.device_name, "Wired + Wireless");
    assert_eq!(metadata.source_label.as_deref(), Some("mic-merged"));
    assert_eq!(metadata.microphone_slot, None);
    assert_eq!(
        metadata.microphone_inputs,
        vec![
            CaptureMicrophoneEntry {
                id: "input-1-wired".to_string(),
                label: "Wired".to_string(),
                core_audio_uid: None,
            },
            CaptureMicrophoneEntry {
                id: "input-2-wireless".to_string(),
                label: "Wireless".to_string(),
                core_audio_uid: None,
            },
        ]
    );
}

#[test]
fn backend_priority_audio_records_one_cleanest_microphone_artifact() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        capture_microphones: Some(vec![
            CaptureMicrophoneEntry {
                id: "input-1-wired".to_string(),
                label: "Wired".to_string(),
                core_audio_uid: None,
            },
            CaptureMicrophoneEntry {
                id: "input-2-wireless".to_string(),
                label: "Wireless".to_string(),
                core_audio_uid: None,
            },
        ]),
        merge_microphone_inputs: Some(false),
        priority_microphone_inputs: Some(true),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        lead_in_padding_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        transcription_enabled: Some(true),
        ..SettingsPatch::default()
    });
    let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
    for (slot, id, label) in [
        (MicrophoneSlot::Primary, "input-1-wired", "Wired"),
        (MicrophoneSlot::Secondary, "input-2-wireless", "Wireless"),
    ] {
        backend
            .start_capture_session_for_slot(slot, 10, base_time, id, label, false)
            .expect("start priority microphone");
    }

    for step in 1..=10 {
        let captured_at = base_time + chrono::Duration::milliseconds(step * 100);
        let (primary, secondary) = if step <= 5 {
            (vec![0.8], vec![0.2])
        } else {
            (vec![0.0], vec![0.0])
        };
        backend
            .process_audio_frame_for_slot(
                MicrophoneSlot::Primary,
                AudioFrame {
                    samples: primary,
                    duration_ms: 100,
                    captured_at,
                },
            )
            .expect("primary priority frame");
        backend
            .process_audio_frame_for_slot(
                MicrophoneSlot::Secondary,
                AudioFrame {
                    samples: secondary,
                    duration_ms: 100,
                    captured_at,
                },
            )
            .expect("secondary priority frame");
    }

    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 1);
    assert_eq!(snapshot.jobs.len(), 1);
    assert!(
        snapshot.jobs[0]
            .audio_path
            .to_string_lossy()
            .contains("mic-priority")
    );
    let metadata: ChunkMetadata = serde_json::from_slice(
        &std::fs::read(snapshot.jobs[0].audio_path.with_extension("json"))
            .expect("priority metadata"),
    )
    .expect("parse priority metadata");
    assert_eq!(metadata.source_label.as_deref(), Some("mic-priority"));
    assert_eq!(metadata.microphone_slot, None);
    assert_eq!(metadata.microphone_inputs.len(), 2);
}

#[test]
fn backend_merged_capture_continues_when_secondary_stops() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        capture_microphones: Some(vec![
            CaptureMicrophoneEntry {
                id: "input-1-wired".to_string(),
                label: "Wired".to_string(),
                core_audio_uid: None,
            },
            CaptureMicrophoneEntry {
                id: "input-2-wireless".to_string(),
                label: "Wireless".to_string(),
                core_audio_uid: None,
            },
        ]),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        lead_in_padding_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        transcription_enabled: Some(true),
        ..SettingsPatch::default()
    });
    let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
    backend
        .start_capture_session_for_slot(
            MicrophoneSlot::Primary,
            10,
            base_time,
            "input-1-wired",
            "Wired",
            false,
        )
        .expect("start primary");
    backend
        .start_capture_session_for_slot(
            MicrophoneSlot::Secondary,
            10,
            base_time,
            "input-2-wireless",
            "Wireless",
            false,
        )
        .expect("start secondary");

    backend
        .process_audio_frame_for_slot(
            MicrophoneSlot::Primary,
            AudioFrame {
                samples: vec![0.8],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(100),
            },
        )
        .expect("buffer primary");
    backend
        .stop_capture_slot(MicrophoneSlot::Secondary)
        .expect("stop secondary");
    assert!(backend.capture_slot_active(MicrophoneSlot::Primary));
    assert!(!backend.capture_slot_active(MicrophoneSlot::Secondary));

    for step in 2..=10 {
        let samples = if step <= 5 { vec![0.8] } else { vec![0.0] };
        backend
            .process_audio_frame_for_slot(
                MicrophoneSlot::Primary,
                AudioFrame {
                    samples,
                    duration_ms: 100,
                    captured_at: base_time + chrono::Duration::milliseconds(step * 100),
                },
            )
            .expect("remaining primary frame");
    }
    backend
        .stop_capture_slot(MicrophoneSlot::Primary)
        .expect("stop primary");

    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 1);
    assert!(
        snapshot.jobs[0]
            .audio_path
            .to_string_lossy()
            .contains("mic-merged")
    );
}

#[test]
fn backend_combined_recordings_name_the_microphones_in_use() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    let microphone = |id: &str, label: &str| CaptureMicrophoneEntry {
        id: id.to_string(),
        label: label.to_string(),
        core_audio_uid: None,
    };
    let wired = microphone("input-1-wired", "Wired");
    let desk = microphone("input-3-desk", "Desk");
    backend.update_settings(parity_settings_patch(
        tmp.path(),
        vec![wired.clone(), microphone("input-2-wireless", "Wireless")],
        false,
        true,
    ));
    let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
    for (slot, id, label) in [
        (MicrophoneSlot::Primary, "input-1-wired", "Wired"),
        (MicrophoneSlot::Secondary, "input-2-wireless", "Wireless"),
    ] {
        backend
            .start_capture_session_for_slot(slot, 10, base_time, id, label, false)
            .expect("start microphone");
    }

    backend
        .stop_capture_slot(MicrophoneSlot::Secondary)
        .expect("stop the old microphone");
    backend.update_settings(SettingsPatch {
        capture_microphones: Some(vec![wired, desk]),
        ..SettingsPatch::default()
    });
    backend
        .start_capture_session_for_slot(
            MicrophoneSlot::Secondary,
            10,
            base_time,
            "input-3-desk",
            "Desk",
            false,
        )
        .expect("start the new microphone");
    feed_constant_frames(
        &mut backend,
        &[MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
        0.8,
        5,
        5,
    );

    let snapshot = backend.queue_snapshot();
    let metadata: ChunkMetadata = serde_json::from_slice(
        &std::fs::read(snapshot.jobs[0].audio_path.with_extension("json")).expect("metadata"),
    )
    .expect("parse metadata");
    assert_eq!(metadata.device_name, "Wired + Desk");
    assert_eq!(metadata.device_id, "input-1-wired+input-3-desk");
}

fn backend_with_two_microphones(save_root: &std::path::Path, mode: (bool, bool)) -> AppBackend {
    let entry = |id: &str, label: &str| CaptureMicrophoneEntry {
        id: id.to_string(),
        label: label.to_string(),
        core_audio_uid: None,
    };
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        capture_microphones: Some(vec![
            entry("input-1-wired", "Wired"),
            entry("input-2-wireless", "Wireless"),
        ]),
        merge_microphone_inputs: Some(mode.0),
        priority_microphone_inputs: Some(mode.1),
        ..wav_settings_patch(save_root)
    });
    backend
}

fn start_microphone(backend: &mut AppBackend, slot: MicrophoneSlot) {
    let (id, label) = match slot {
        MicrophoneSlot::Primary => ("input-1-wired", "Wired"),
        MicrophoneSlot::Secondary => ("input-2-wireless", "Wireless"),
    };
    let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
    backend
        .start_capture_session_for_slot(slot, 10, base_time, id, label, false)
        .expect("start microphone");
}

const MICROPHONE_MODES: [(bool, bool); 3] = [(true, false), (false, true), (false, false)];

#[test]
fn backend_opens_the_secondary_microphone_again_only_during_a_recording() {
    for mode in MICROPHONE_MODES {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mut backend = backend_with_two_microphones(tmp.path(), mode);
        let wanted = |backend: &AppBackend| {
            backend
                .secondary_microphone_to_recover()
                .map(|microphone| microphone.label)
        };
        let wireless = Some("Wireless".to_string());
        assert_eq!(wanted(&backend), None, "{mode:?}: before the start");

        start_microphone(&mut backend, MicrophoneSlot::Primary);
        start_microphone(&mut backend, MicrophoneSlot::Secondary);
        backend
            .stop_capture_slot(MicrophoneSlot::Secondary)
            .expect("lose the secondary");
        assert_eq!(wanted(&backend), wireless, "{mode:?}: secondary lost");

        backend
            .stop_capture_slot(MicrophoneSlot::Primary)
            .expect("lose the primary");
        backend.capture_slot_start_failed(MicrophoneSlot::Primary, "unplugged");
        assert_eq!(wanted(&backend), wireless, "{mode:?}: both lost");

        backend.stop_capture_session().expect("stop");
        assert_eq!(wanted(&backend), None, "{mode:?}: after the stop");
    }
}

#[test]
fn backend_waits_for_the_primary_microphone_while_the_secondary_records() {
    for mode in MICROPHONE_MODES {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mut backend = backend_with_two_microphones(tmp.path(), mode);
        backend.capture_slot_start_failed(MicrophoneSlot::Primary, "unplugged");
        start_microphone(&mut backend, MicrophoneSlot::Secondary);
        assert!(backend.mic_recovery_pending(), "{mode:?}: not waited for");

        start_microphone(&mut backend, MicrophoneSlot::Primary);
        assert!(!backend.mic_recovery_pending(), "{mode:?}: it is back");
        assert!(
            backend.capture_slot_active(MicrophoneSlot::Secondary),
            "{mode:?}: the secondary stopped",
        );
    }
}

#[test]
fn backend_keeps_independent_dual_microphone_artifacts_when_merge_is_off() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        capture_microphones: Some(vec![
            CaptureMicrophoneEntry {
                id: "input-1-wired".to_string(),
                label: "Wired".to_string(),
                core_audio_uid: None,
            },
            CaptureMicrophoneEntry {
                id: "input-2-wireless".to_string(),
                label: "Wireless".to_string(),
                core_audio_uid: None,
            },
        ]),
        merge_microphone_inputs: Some(false),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        lead_in_padding_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        transcription_enabled: Some(true),
        ..SettingsPatch::default()
    });
    let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
    for (slot, id, label) in [
        (MicrophoneSlot::Primary, "input-1-wired", "Wired"),
        (MicrophoneSlot::Secondary, "input-2-wireless", "Wireless"),
    ] {
        backend
            .start_capture_session_for_slot(slot, 10, base_time, id, label, false)
            .expect("start microphone");
    }

    for step in 1..=10 {
        let captured_at = base_time + chrono::Duration::milliseconds(step * 100);
        let samples = if step <= 5 { vec![0.8] } else { vec![0.0] };
        for slot in [MicrophoneSlot::Primary, MicrophoneSlot::Secondary] {
            backend
                .process_audio_frame_for_slot(
                    slot,
                    AudioFrame {
                        samples: samples.clone(),
                        duration_ms: 100,
                        captured_at,
                    },
                )
                .expect("microphone frame");
        }
    }

    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 2);
    let paths = snapshot
        .jobs
        .iter()
        .map(|job| job.audio_path.to_string_lossy())
        .collect::<Vec<_>>();
    assert!(paths.iter().any(|path| path.contains("mic-primary-wired")));
    assert!(
        paths
            .iter()
            .any(|path| path.contains("mic-secondary-wireless"))
    );
    let started_keys = backend
        .drain_live_events()
        .into_iter()
        .filter_map(|event| match event {
            LiveTranscriptEvent::Started { source_key, .. } => Some(source_key),
            _ => None,
        })
        .collect::<Vec<_>>();
    assert!(
        started_keys
            .iter()
            .any(|key| key == "microphone:input-1-wired")
    );
    assert!(
        started_keys
            .iter()
            .any(|key| key == "microphone:input-2-wireless")
    );
}

#[test]
fn backend_enqueues_completed_youtube_system_capture_chunks() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        transcription_enabled: Some(true),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();
    backend
        .start_system_capture_session(
            10,
            base_time,
            "Google Chrome".into(),
            "youtube".into(),
            "youtube".into(),
        )
        .expect("start system capture");

    for end_ms in [100, 200] {
        backend
            .process_system_audio_frame(AudioFrame {
                samples: vec![0.8],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("youtube audio frame");
    }
    for end_ms in [300, 400, 500] {
        backend
            .process_system_audio_frame(AudioFrame {
                samples: vec![0.0],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("youtube silence frame");
    }

    let expected_local = base_time.with_timezone(&chrono::Local);
    let expected_dir = expected_local.format("%Y%m%d").to_string();
    let expected_stem = expected_local.format("%y%m%d-%H%M%S").to_string();
    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 1);
    assert!(
        snapshot.jobs[0]
            .audio_path
            .ends_with(format!("{expected_dir}/{expected_stem}-youtube.wav"))
    );

    let metadata_path = snapshot.jobs[0].audio_path.with_extension("json");
    let metadata: ChunkMetadata =
        serde_json::from_slice(&std::fs::read(metadata_path).expect("metadata"))
            .expect("metadata json");
    assert_eq!(metadata.source, ChunkSource::System);
    assert_eq!(metadata.source_label.as_deref(), Some("youtube"));
    assert_eq!(metadata.transcription_status, TranscriptionStatus::Queued);
}

#[test]
fn backend_records_microphone_and_youtube_as_separate_parallel_inputs() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        transcription_enabled: Some(true),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();
    backend
        .start_capture_session_with_device(10, base_time, "default", "System Default", false)
        .expect("start mic capture");
    backend
        .start_system_capture_session(
            10,
            base_time,
            "Google Chrome".into(),
            "youtube".into(),
            "youtube".into(),
        )
        .expect("start youtube capture");

    for end_ms in [100, 200] {
        backend
            .process_audio_frame(AudioFrame {
                samples: vec![0.8],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("mic frame");
        backend
            .process_system_audio_frame(AudioFrame {
                samples: vec![0.7],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("youtube frame");
    }
    for end_ms in [300, 400, 500] {
        backend
            .process_audio_frame(AudioFrame {
                samples: vec![0.0],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("mic silence");
        backend
            .process_system_audio_frame(AudioFrame {
                samples: vec![0.0],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("youtube silence");
    }

    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 2);
    let expected_local = base_time.with_timezone(&chrono::Local);
    let expected_stem = expected_local.format("%y%m%d-%H%M%S").to_string();
    let mut paths = snapshot
        .jobs
        .iter()
        .map(|job| job.audio_path.clone())
        .collect::<Vec<_>>();
    paths.sort();
    assert!(
        paths
            .iter()
            .any(|path| path.ends_with(format!("{expected_stem}.wav")))
    );
    assert!(
        paths
            .iter()
            .any(|path| path.ends_with(format!("{expected_stem}-youtube.wav")))
    );

    let mic_metadata: ChunkMetadata =
        serde_json::from_slice(&std::fs::read(paths[0].with_extension("json")).expect("metadata"))
            .expect("metadata json");
    let youtube_metadata: ChunkMetadata =
        serde_json::from_slice(&std::fs::read(paths[1].with_extension("json")).expect("metadata"))
            .expect("metadata json");
    let sources = [mic_metadata.source, youtube_metadata.source];
    assert!(sources.contains(&ChunkSource::Microphone));
    assert!(sources.contains(&ChunkSource::System));
}

#[test]
fn backend_uses_frame_capture_time_for_recording_filename() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        transcription_enabled: Some(true),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();
    backend
        .start_capture_session_with_device(10, base_time, "default", "System Default", false)
        .expect("start capture session");

    for end_ms in [60_100, 60_200] {
        backend
            .process_audio_frame(AudioFrame {
                samples: vec![0.8],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("speech frame");
    }
    for end_ms in [60_300, 60_400, 60_500] {
        backend
            .process_audio_frame(AudioFrame {
                samples: vec![0.0],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("silence frame");
    }

    let expected_started_at = base_time + chrono::Duration::seconds(60);
    let expected_local = expected_started_at.with_timezone(&chrono::Local);
    let expected_dir = expected_local.format("%Y%m%d").to_string();
    let expected_stem = expected_local.format("%y%m%d-%H%M%S").to_string();
    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 1);
    assert!(
        snapshot.jobs[0]
            .audio_path
            .ends_with(format!("{expected_dir}/{expected_stem}.wav"))
    );

    let metadata_path = snapshot.jobs[0].audio_path.with_extension("json");
    let metadata: ChunkMetadata =
        serde_json::from_slice(&std::fs::read(metadata_path).expect("metadata"))
            .expect("metadata json");
    assert_eq!(metadata.started_at, expected_started_at);
}

#[test]
fn dictation_suspends_overlapping_vor_transcription_without_dropping_audio() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        transcription_enabled: Some(true),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        ..SettingsPatch::default()
    });
    let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
    backend
        .start_capture_session_with_device(10, base_time, "default", "System Default", false)
        .expect("start VOR capture");
    backend
        .process_audio_frame(AudioFrame {
            samples: vec![0.8],
            duration_ms: 100,
            captured_at: base_time + chrono::Duration::milliseconds(100),
        })
        .expect("start an overlapping VOR chunk");
    backend.set_live_transcription_suspended_for_dictation(true);

    for step in 2..=5 {
        backend
            .process_audio_frame(AudioFrame {
                samples: if step <= 2 { vec![0.8] } else { vec![0.0] },
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(step * 100),
            })
            .expect("process suspended VOR frame");
    }

    assert_eq!(backend.queue_snapshot().pending_count, 0);
    let (dir, stem) = epoch_local_path_parts();
    let metadata_path = tmp.path().join(dir).join(format!("{stem}.json"));
    let metadata: ChunkMetadata =
        serde_json::from_slice(&std::fs::read(metadata_path).expect("suspended VOR metadata"))
            .expect("metadata json");
    assert_eq!(
        metadata.transcription_status,
        TranscriptionStatus::NotRequested
    );
    assert!(
        backend
            .drain_live_events()
            .iter()
            .all(|event| !matches!(event, LiveTranscriptEvent::SamplesReady { .. }))
    );

    backend.set_live_transcription_suspended_for_dictation(false);
    backend
        .stop_capture_session()
        .expect("stop first VOR capture");
    let resumed_at = base_time + chrono::Duration::seconds(60);
    backend
        .start_capture_session_with_device(10, resumed_at, "default", "System Default", false)
        .expect("restart resumed VOR capture");
    for step in 1..=5 {
        backend
            .process_audio_frame(AudioFrame {
                samples: if step <= 2 { vec![0.8] } else { vec![0.0] },
                duration_ms: 100,
                captured_at: resumed_at + chrono::Duration::milliseconds(step * 100),
            })
            .expect("process resumed VOR frame");
    }
    assert_eq!(backend.queue_snapshot().pending_count, 1);
}

#[test]
fn backend_live_events_hide_overlay_context_when_the_overlay_is_disabled() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    write_ready_local_model(&model_directory, "whisper-medium");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        show_floating_overlay: Some(false),
        floating_overlay_position: Some(FloatingOverlayPosition::Bottom),
        transcription_enabled: Some(true),
        ..SettingsPatch::default()
    });

    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");

    for _ in 0..5 {
        backend
            .process_audio_samples_for_test(&[0.8; 1], 100)
            .expect("speech");
    }
    for _ in 0..21 {
        backend
            .process_audio_samples_for_test(&[0.0; 1], 100)
            .expect("silence");
    }

    let events = backend.drain_live_events();
    let started_overlay_position = events.iter().find_map(|event| match event {
        LiveTranscriptEvent::Started {
            overlay_position, ..
        } => Some(*overlay_position),
        _ => None,
    });
    let committed_overlay_context = events.iter().find_map(|event| match event {
        LiveTranscriptEvent::Committed {
            overlay_position,
            will_transcribe,
            ..
        } => Some((*overlay_position, *will_transcribe)),
        _ => None,
    });

    assert_eq!(started_overlay_position, Some(FloatingOverlayPosition::Off));
    assert_eq!(
        committed_overlay_context,
        Some((FloatingOverlayPosition::Off, true))
    );
}

#[test]
fn backend_manual_import_queues_only_existing_audio_files() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("meeting.wav");
    let text_path = tmp.path().join("notes.txt");
    let directory_path = tmp.path().join("folder.m4a");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    std::fs::write(&text_path, b"not audio").expect("text");
    std::fs::create_dir(&directory_path).expect("directory");
    let mut backend = AppBackend::default();

    backend.enqueue_audio_file(&text_path, Some("whisper-medium".to_string()));
    backend.enqueue_audio_file(&directory_path, Some("whisper-medium".to_string()));
    let snapshot = backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));

    assert_eq!(snapshot.pending_count, 1);
    assert_eq!(snapshot.jobs[0].audio_path, audio_path);
}

#[test]
fn backend_regenerate_transcript_requeues_completed_audio_and_clears_sidecars() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_dir = tmp.path().join("models");
    write_ready_local_model(&model_dir, "whisper-medium");
    let audio_path = tmp.path().join("20260611").join("024304-spotify.wav");
    std::fs::create_dir_all(audio_path.parent().expect("audio parent")).expect("audio dir");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    let now = chrono::Utc::now();
    let metadata = ChunkMetadata {
        model_id: "whisper-medium".into(),
        requested_model_id: None,
        effective_model_id: None,
        fallback_from_model_id: None,
        device_id: "custom-source-2".into(),
        device_name: "Spotify".into(),
        sample_rate: 16_000,
        threshold_dbfs: -42.0,
        attack_ms: 100,
        release_ms: 1_000,
        pre_roll_ms: 1_000,
        lead_in_padding_ms: 300,
        post_roll_ms: 300,
        min_chunk_ms: 600,
        max_chunk_ms: 120_000,
        started_at: now,
        ended_at: now,
        duration_ms: 1000,
        transcription_status: TranscriptionStatus::Queued,
        transcribed_at: None,
        transcript_text: None,
        original_transcript_text: None,
        typed: None,
        app_version: "0.0.0".into(),
        used_fallback_device: false,
        live_capture_chunk_id: None,
        source: ChunkSource::System,
        source_label: Some("Spotify".into()),
        microphone_slot: None,
        microphone_inputs: Vec::new(),
    };
    std::fs::write(
        audio_path.with_extension("json"),
        serde_json::to_vec_pretty(&metadata).expect("metadata json"),
    )
    .expect("metadata");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_dir.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".into()),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));
    backend
        .process_next_transcription_with(StaticTranscriber::default())
        .expect("complete imported job");
    std::fs::write(audio_path.with_extension("txt"), b"old transcript\n").expect("old transcript");
    std::fs::write(audio_path.with_extension("error.txt"), b"old error\n").expect("old error");

    let snapshot = backend
        .regenerate_transcript(&audio_path, None)
        .expect("regenerate transcript");

    assert_eq!(snapshot.pending_count, 1);
    let job = snapshot
        .jobs
        .iter()
        .find(|job| job.audio_path == audio_path)
        .expect("requeued job");
    assert_eq!(job.status, QueueJobStatus::Pending);
    assert_eq!(job.model_id, "whisper-medium");
    assert!(!audio_path.with_extension("txt").exists());
    assert!(!audio_path.with_extension("error.txt").exists());
    let updated: ChunkMetadata = serde_json::from_slice(
        &std::fs::read(audio_path.with_extension("json")).expect("metadata"),
    )
    .expect("metadata json");
    assert_eq!(updated.transcription_status, TranscriptionStatus::Queued);
}

#[test]
fn a_dictation_is_transcribed_again_in_the_dictation_language() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_dir = tmp.path().join("models");
    write_ready_local_models(&model_dir, &["whisper-small"]);
    for (label, language) in [
        ("Microphone", TranscriptionLanguage::Ko),
        ("Dictation", TranscriptionLanguage::Ja),
    ] {
        let mut backend = AppBackend::default();
        backend.update_settings(SettingsPatch {
            model_directory: Some(model_dir.to_string_lossy().to_string()),
            selected_model: Some("whisper-small".into()),
            transcription_language: Some(TranscriptionLanguage::Ko),
            dictation_language: Some(TranscriptionLanguage::Ja),
            ..SettingsPatch::default()
        });
        let audio_path = tmp.path().join(format!("{label}.wav"));
        std::fs::write(&audio_path, b"wav bytes").expect("audio");
        std::fs::write(
            audio_path.with_extension("json"),
            format!(r#"{{"source":"microphone","source_label":"{label}"}}"#),
        )
        .expect("metadata");
        backend.enqueue_audio_file(&audio_path, None);
        let started = backend.start_next_transcription_job().expect("a job");
        assert_eq!(started.language, language);
    }
}

#[test]
fn backend_regenerate_transcript_accepts_an_explicit_ready_model() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_dir = tmp.path().join("models");
    write_ready_local_models(&model_dir, &["whisper-medium", "whisper-small"]);
    let audio_path = tmp.path().join("20260611").join("024305-youtube.mp3");
    std::fs::create_dir_all(audio_path.parent().expect("audio parent")).expect("audio dir");
    std::fs::write(&audio_path, b"mp3 bytes").expect("audio");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_dir.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".into()),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));

    let snapshot = backend
        .regenerate_transcript(&audio_path, Some("whisper-small".to_string()))
        .expect("regenerate transcript with tiny");

    let job = snapshot
        .jobs
        .iter()
        .find(|job| job.audio_path == audio_path)
        .expect("requeued job");
    assert_eq!(job.status, QueueJobStatus::Pending);
    assert_eq!(job.model_id, "whisper-small");
}

#[test]
fn backend_reprocesses_failed_skipped_warning_and_clean_jobs_with_an_explicit_model() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_dir = tmp.path().join("models");
    write_ready_local_models(&model_dir, &["whisper-medium", "whisper-small"]);
    let failed_audio = tmp.path().join("20260611").join("failed.wav");
    let skipped_audio = tmp.path().join("20260611").join("skipped.wav");
    let warning_audio = tmp.path().join("20260611").join("warning.wav");
    let clean_audio = tmp.path().join("20260611").join("clean.wav");
    std::fs::create_dir_all(failed_audio.parent().expect("audio parent")).expect("audio dir");
    std::fs::write(&failed_audio, b"failed audio").expect("failed audio");
    std::fs::write(&skipped_audio, b"skipped audio").expect("skipped audio");
    std::fs::write(&warning_audio, b"warning audio").expect("warning audio");
    std::fs::write(&clean_audio, b"clean audio").expect("clean audio");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_dir.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".into()),
        ..SettingsPatch::default()
    });
    let mut enqueue = |audio: &PathBuf| {
        backend
            .enqueue_audio_file(audio, Some("whisper-medium".into()))
            .jobs
            .into_iter()
            .find(|job| &job.audio_path == audio)
            .expect("queued job")
            .id
    };
    let failed_id = enqueue(&failed_audio);
    let skipped_id = enqueue(&skipped_audio);
    let warning_id = enqueue(&warning_audio);
    let clean_id = enqueue(&clean_audio);
    backend
        .finish_transcription_job(TranscriptionJobOutcome::failed(failed_id, "mock failure"))
        .expect("fail first job");
    backend.skip_job(skipped_id).expect("skip second job");
    backend
        .finish_transcription_job(TranscriptionJobOutcome::completed_with_issue(
            warning_id,
            QueueJobIssue::warning(
                QueueIssueCode::TranscriptArtifact,
                "Low-confidence transcript: bracket-flood",
            ),
        ))
        .expect("complete warning");
    backend
        .finish_transcription_job(TranscriptionJobOutcome::completed(clean_id))
        .expect("complete clean job");
    backend.mark_all_activity_read();
    std::fs::write(failed_audio.with_extension("error.txt"), b"old error").expect("error sidecar");
    std::fs::write(skipped_audio.with_extension("txt"), b"old transcript").expect("text sidecar");
    std::fs::write(warning_audio.with_extension("txt"), "[noise]\n").expect("warning transcript");
    std::fs::write(clean_audio.with_extension("txt"), "clean transcript\n")
        .expect("clean transcript");

    let snapshot = backend
        .reprocess_jobs(
            vec![failed_id, skipped_id, warning_id, clean_id],
            "whisper-small".into(),
        )
        .expect("reprocess selected jobs");

    assert_eq!(snapshot.pending_count, 4);
    assert_eq!(snapshot.failed_count, 0);
    for (label, id, sidecar) in [
        (
            "failed",
            failed_id,
            failed_audio.with_extension("error.txt"),
        ),
        ("skipped", skipped_id, skipped_audio.with_extension("txt")),
        ("warning", warning_id, warning_audio.with_extension("txt")),
        ("clean", clean_id, clean_audio.with_extension("txt")),
    ] {
        let job = snapshot.jobs.iter().find(|job| job.id == id).expect(label);
        assert_eq!(job.status, QueueJobStatus::Pending, "{label}");
        assert_eq!(job.model_id, "whisper-small", "{label}");
        assert_eq!(job.error, None, "{label}");
        assert_eq!(job.issue, None, "{label}");
        assert!(!job.is_read, "{label}");
        assert_eq!(
            job.transcription_options,
            Some(backend.settings().transcription_options),
            "{label}"
        );
        assert!(!sidecar.exists(), "{label} sidecar was not reset");
    }
}

#[test]
fn backend_reprocess_jobs_rejects_an_active_batch_without_mutating_the_queue() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_dir = tmp.path().join("models");
    write_ready_local_model(&model_dir, "whisper-medium");
    let issue_audio = tmp.path().join("issue.wav");
    let pending_audio = tmp.path().join("pending.wav");
    std::fs::write(&issue_audio, b"issue audio").expect("issue audio");
    std::fs::write(&pending_audio, b"pending audio").expect("pending audio");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_dir.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".into()),
        ..SettingsPatch::default()
    });
    let issue_id = backend
        .enqueue_audio_file(&issue_audio, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == issue_audio)
        .expect("issue job")
        .id;
    let pending_id = backend
        .enqueue_audio_file(&pending_audio, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == pending_audio)
        .expect("pending job")
        .id;
    backend
        .finish_transcription_job(TranscriptionJobOutcome::failed(issue_id, "mock failure"))
        .expect("fail issue job");
    let before = backend.queue_snapshot();

    let error = backend
        .reprocess_jobs(vec![issue_id, pending_id], "whisper-medium".into())
        .expect_err("pending jobs cannot be batch reprocessed");

    assert!(error.contains("cannot be reprocessed"));
    assert_eq!(backend.queue_snapshot(), before);
}

#[test]
fn backend_reprocesses_with_realtime_models_and_preserves_replay_after_restart() {
    for model_id in ["soniox-realtime-v5", "openai-gpt-live-transcribe"] {
        let tmp = tempfile::tempdir().unwrap();
        let audio_path = tmp.path().join("saved.wav");
        std::fs::write(&audio_path, b"saved audio").unwrap();
        let mut backend = AppBackend::load_from_dir(tmp.path()).unwrap();
        backend.update_settings(SettingsPatch {
            model_directory: Some(tmp.path().join("models").to_string_lossy().into()),
            selected_model: Some(model_id.into()),
            ..SettingsPatch::default()
        });
        let queued = backend.enqueue_audio_file(&audio_path, Some(model_id.into()));
        let original = queued
            .jobs
            .iter()
            .find(|job| job.audio_path == audio_path)
            .unwrap();
        assert!(!original.replay_recorded_audio);
        let mut legacy_job = serde_json::to_value(original).unwrap();
        legacy_job
            .as_object_mut()
            .unwrap()
            .remove("replay_recorded_audio");
        assert!(
            !serde_json::from_value::<wakenote::queue::QueueJob>(legacy_job)
                .unwrap()
                .replay_recorded_audio
        );
        backend
            .finish_transcription_job(TranscriptionJobOutcome::failed(original.id, "old failure"))
            .unwrap();
        let queued = backend
            .reprocess_jobs(vec![original.id], model_id.into())
            .unwrap();
        assert!(
            queued
                .jobs
                .iter()
                .find(|job| job.id == original.id)
                .unwrap()
                .replay_recorded_audio
        );

        let mut restored = AppBackend::load_from_dir(tmp.path()).unwrap();
        let started = restored.start_next_transcription_job().unwrap();
        assert_eq!(started.job.model_id, model_id);
        assert!(started.job.replay_recorded_audio);
    }
}

#[test]
fn backend_retry_reruns_completed_and_skipped_jobs_after_resetting_sidecars() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let completed_audio = tmp.path().join("completed.wav");
    let skipped_audio = tmp.path().join("skipped.wav");
    std::fs::write(&completed_audio, b"completed audio").expect("completed audio");
    std::fs::write(&skipped_audio, b"skipped audio").expect("skipped audio");
    let mut backend = AppBackend::default();
    let completed_id = backend
        .enqueue_audio_file(&completed_audio, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == completed_audio)
        .expect("completed job")
        .id;
    let skipped_id = backend
        .enqueue_audio_file(&skipped_audio, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == skipped_audio)
        .expect("skipped job")
        .id;
    backend
        .finish_transcription_job(TranscriptionJobOutcome::completed(completed_id))
        .expect("complete job");
    backend.skip_job(skipped_id).expect("skip job");
    std::fs::write(
        completed_audio.with_extension("txt"),
        "completed transcript",
    )
    .expect("completed transcript");
    std::fs::write(skipped_audio.with_extension("txt"), "skipped transcript")
        .expect("skipped transcript");

    backend
        .retry_job(completed_id)
        .expect("rerun completed job");
    backend.retry_job(skipped_id).expect("rerun skipped job");

    let snapshot = backend.queue_snapshot();
    for id in [completed_id, skipped_id] {
        let job = snapshot.jobs.iter().find(|job| job.id == id).expect("job");
        assert_eq!(job.status, QueueJobStatus::Pending);
        assert_eq!(job.issue, None);
        assert!(!job.is_read);
    }
    assert!(!completed_audio.with_extension("txt").exists());
    assert!(!skipped_audio.with_extension("txt").exists());
}

#[test]
fn backend_removes_only_jobs_whose_audio_reached_trash_or_was_already_missing() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let trashed_audio = tmp.path().join("trashed.wav");
    let failed_audio = tmp.path().join("failed.wav");
    let missing_audio = tmp.path().join("missing.wav");
    for path in [&trashed_audio, &failed_audio, &missing_audio] {
        std::fs::write(path, b"audio").expect("audio fixture");
    }
    let mut backend = AppBackend::default();
    let trashed_id = backend
        .enqueue_audio_file(&trashed_audio, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == trashed_audio)
        .expect("trashed job")
        .id;
    let failed_id = backend
        .enqueue_audio_file(&failed_audio, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == failed_audio)
        .expect("failed job")
        .id;
    let missing_id = backend
        .enqueue_audio_file(&missing_audio, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == missing_audio)
        .expect("missing job")
        .id;
    std::fs::remove_file(&missing_audio).expect("remove missing fixture");

    let outcome = backend
        .trash_activity_jobs_with(
            vec![trashed_id, failed_id, missing_id, trashed_id],
            |path| {
                if path == failed_audio {
                    return Err("Trash is unavailable".to_string());
                }
                std::fs::remove_file(path).map_err(|error| error.to_string())
            },
        )
        .expect("valid batch");

    assert_eq!(outcome.removed_ids, vec![trashed_id, missing_id]);
    assert_eq!(outcome.trashed_ids, vec![trashed_id]);
    assert_eq!(outcome.missing_ids, vec![missing_id]);
    assert_eq!(outcome.failures.len(), 1);
    assert_eq!(outcome.failures[0].id, failed_id);
    assert_eq!(outcome.failures[0].audio_path, failed_audio);
    assert_eq!(outcome.failures[0].error, "Trash is unavailable");
    assert_eq!(outcome.queue.jobs.len(), 1);
    assert_eq!(outcome.queue.jobs[0].id, failed_id);
    assert!(failed_audio.exists());
    assert!(!trashed_audio.exists());
}

#[test]
fn backend_rejects_a_running_job_before_moving_any_audio_to_trash() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_dir = tmp.path().join("models");
    write_ready_local_model(&model_dir, "whisper-medium");
    let audio_path = tmp.path().join("running.wav");
    std::fs::write(&audio_path, b"audio").expect("audio fixture");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_dir.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".into()),
        ..SettingsPatch::default()
    });
    let job_id = backend
        .enqueue_audio_file(&audio_path, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == audio_path)
        .expect("running job")
        .id;
    backend
        .start_next_transcription_job()
        .expect("start transcription job");
    let before = backend.queue_snapshot();

    let error = backend
        .trash_activity_jobs_with(vec![job_id], |path| {
            std::fs::remove_file(path).map_err(|error| error.to_string())
        })
        .expect_err("running job cannot be trashed");

    assert!(error.contains("currently running"));
    assert_eq!(backend.queue_snapshot(), before);
    assert!(audio_path.exists());
}

#[test]
fn backend_cancels_an_exact_active_job_and_ignores_its_late_outcome() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_dir = tmp.path().join("models");
    write_ready_local_model(&model_dir, "whisper-medium");
    let audio_path = tmp.path().join("running.m4a");
    std::fs::write(&audio_path, b"audio").expect("audio fixture");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_dir.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".into()),
        ..SettingsPatch::default()
    });
    let job_id = backend
        .enqueue_audio_file(&audio_path, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == audio_path)
        .expect("queued job")
        .id;
    backend
        .start_next_transcription_job()
        .expect("start transcription job");

    assert!(backend.transcription_job_is_active(job_id));
    assert!(backend.transcription_output_allowed(&audio_path));
    backend
        .cancel_transcription_job(job_id)
        .expect("cancel exact job");
    assert!(backend.transcription_job_is_active(job_id));
    assert!(backend.transcription_job_was_cancelled(job_id));
    assert!(!backend.transcription_output_allowed(&audio_path));

    backend
        .finish_transcription_job(TranscriptionJobOutcome::completed(job_id))
        .expect("late outcome is ignored");
    assert!(!backend.transcription_job_is_active(job_id));
    assert_eq!(
        backend
            .queue_snapshot()
            .jobs
            .into_iter()
            .find(|job| job.id == job_id)
            .expect("cancelled job")
            .status,
        QueueJobStatus::Cancelled
    );
}

#[test]
fn backend_prepares_running_activity_for_deletion_and_waits_for_worker_acknowledgement() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_dir = tmp.path().join("models");
    write_ready_local_model(&model_dir, "whisper-medium");
    let audio_path = tmp.path().join("delete-running.m4a");
    std::fs::write(&audio_path, b"audio").expect("audio fixture");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_dir.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".into()),
        ..SettingsPatch::default()
    });
    let job_id = backend
        .enqueue_audio_file(&audio_path, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == audio_path)
        .expect("queued job")
        .id;
    backend
        .start_next_transcription_job()
        .expect("start transcription job");

    let snapshot = backend
        .prepare_activity_jobs_for_deletion(&[job_id])
        .expect("prepare deletion");
    assert_eq!(snapshot.jobs[0].status, QueueJobStatus::Cancelled);
    assert!(backend.transcription_job_is_active(job_id));

    backend.acknowledge_cancelled_transcription(job_id);
    assert!(!backend.transcription_job_is_active(job_id));
    let result = backend
        .trash_activity_jobs_with(vec![job_id], |path| {
            std::fs::remove_file(path).map_err(|error| error.to_string())
        })
        .expect("trash acknowledged job");
    assert_eq!(result.removed_ids, vec![job_id]);
    assert!(!audio_path.exists());
}

#[test]
fn backend_trashes_selected_transcript_bundles_and_refreshes_the_day_index() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let save_root = tmp.path().join("WakeNote");
    let day = save_root.join("20260807");
    let fake_trash = tmp.path().join("Trash");
    std::fs::create_dir_all(&day).expect("day");
    std::fs::create_dir_all(&fake_trash).expect("fake Trash");
    let transcript = day.join("260807-120000-mic.txt");
    let audio = transcript.with_extension("m4a");
    let metadata = transcript.with_extension("json");
    let error = transcript.with_extension("error.txt");
    let unrelated = day.join("260807-120100-mic.txt");
    std::fs::write(&transcript, "selected transcript").expect("transcript");
    std::fs::write(&audio, b"audio").expect("audio");
    std::fs::write(&metadata, b"{}").expect("metadata");
    std::fs::write(&error, "old error").expect("error");
    std::fs::write(&unrelated, "keep me").expect("unrelated transcript");
    wakenote::commands::rebuild_transcript_day_index_from_save_root(
        &save_root,
        "2026-08-07",
        false,
    )
    .expect("initial day index");

    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(save_root.to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });
    let job_id = backend
        .enqueue_audio_file(&audio, None)
        .jobs
        .into_iter()
        .find(|job| job.audio_path == audio)
        .expect("queued recording")
        .id;
    let outcome = backend
        .trash_transcripts_with(vec![transcript.clone()], |reference| {
            wakenote::trash::move_recording_bundle_to_trash_with(reference, |stage_path| {
                let destination = fake_trash.join(stage_path.file_name().expect("stage name"));
                std::fs::rename(stage_path, &destination).map_err(|error| error.to_string())?;
                Ok(destination)
            })
        })
        .expect("trash selected transcript");

    assert_eq!(outcome.removed_transcript_paths, vec![transcript.clone()]);
    assert_eq!(outcome.trashed_transcript_paths, vec![transcript.clone()]);
    assert!(outcome.missing_transcript_paths.is_empty());
    assert!(outcome.failures.is_empty());
    for path in [&transcript, &audio, &metadata, &error] {
        assert!(!path.exists(), "bundle member remained: {}", path.display());
    }
    assert!(unrelated.exists());
    assert!(
        backend
            .queue_snapshot()
            .jobs
            .iter()
            .all(|job| job.id != job_id)
    );
    let refreshed =
        wakenote::commands::transcripts_for_day_from_save_root(&save_root, "2026-08-07", false);
    assert_eq!(refreshed.len(), 1);
    assert_eq!(refreshed[0].transcript_path, unrelated.to_string_lossy());
}

#[test]
fn backend_restores_transcript_bundle_when_day_index_refresh_fails() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let save_root = tmp.path().join("WakeNote");
    let day = save_root.join("20260807");
    let fake_trash = tmp.path().join("Trash");
    std::fs::create_dir_all(&day).expect("day");
    std::fs::create_dir_all(&fake_trash).expect("fake Trash");
    std::fs::create_dir(day.join("all.json.tmp")).expect("block index temp write");
    let transcript = day.join("260807-120000-mic.txt");
    let audio = transcript.with_extension("m4a");
    let metadata = transcript.with_extension("json");
    for path in [&transcript, &audio, &metadata] {
        std::fs::write(path, b"fixture").expect("bundle fixture");
    }
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(save_root.to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    let outcome = backend
        .trash_transcripts_with(vec![transcript.clone()], |reference| {
            wakenote::trash::move_recording_bundle_to_trash_with(reference, |stage_path| {
                let destination = fake_trash.join(stage_path.file_name().expect("stage name"));
                std::fs::rename(stage_path, &destination).map_err(|error| error.to_string())?;
                Ok(destination)
            })
        })
        .expect("transaction result");

    assert!(outcome.removed_transcript_paths.is_empty());
    assert_eq!(outcome.failures.len(), 1);
    assert!(outcome.failures[0].error.contains("bundle restored"));
    assert!(transcript.exists());
    assert!(audio.exists());
    assert!(metadata.exists());
}

#[test]
fn backend_system_capture_emits_live_transcript_events() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    write_ready_local_model(&model_directory, "whisper-medium");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".into()),
        show_floating_overlay: Some(true),
        floating_overlay_position: Some(FloatingOverlayPosition::Bottom),
        transcription_enabled: Some(true),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();
    backend
        .start_system_capture_session(
            10,
            base_time,
            "Google Chrome".into(),
            "youtube".into(),
            "youtube".into(),
        )
        .expect("start system capture");

    for end_ms in [100, 200, 300, 400, 500, 600, 700, 800, 900, 1_000, 1_100] {
        backend
            .process_system_audio_frame(AudioFrame {
                samples: vec![0.8],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("youtube audio frame");
    }
    for end_ms in [1_200, 1_300, 1_400] {
        backend
            .process_system_audio_frame(AudioFrame {
                samples: vec![0.0],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("youtube silence frame");
    }

    let events = backend.drain_live_events();
    assert!(
        events
            .iter()
            .any(|event| matches!(event, LiveTranscriptEvent::Started { .. }))
    );
    assert!(
        events
            .iter()
            .any(|event| matches!(event, LiveTranscriptEvent::SamplesReady { .. }))
    );
    assert!(events.iter().any(|event| matches!(
        event,
        LiveTranscriptEvent::Committed {
            overlay_position: FloatingOverlayPosition::Bottom,
            will_transcribe: true,
            ..
        }
    )));
}

#[test]
fn backend_records_fallback_microphone_in_status_and_metadata() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        selected_microphone: Some("input-missing-airpods".to_string()),
        selected_microphone_label: Some("Missing AirPods".to_string()),
        ..SettingsPatch::default()
    });
    let status = backend
        .start_capture_session_with_device(
            10,
            chrono::DateTime::<chrono::Utc>::UNIX_EPOCH,
            "default",
            "System Default",
            true,
        )
        .expect("start fallback capture session");

    assert_eq!(status.active_microphone, "System Default");
    assert_eq!(
        status.microphone_warning.as_deref(),
        Some("Pinned microphone Missing AirPods is unavailable; using System Default")
    );

    for _ in 0..5 {
        backend
            .process_audio_samples_for_test(&[0.8; 1], 100)
            .expect("speech");
    }
    backend.stop_capture_session().expect("stop");

    let (dir, stem) = epoch_local_path_parts();
    let metadata_path = tmp.path().join(&dir).join(format!("{stem}.json"));
    let metadata: ChunkMetadata =
        serde_json::from_slice(&std::fs::read(metadata_path).expect("metadata"))
            .expect("metadata json");
    assert_eq!(metadata.device_id, "default");
    assert_eq!(metadata.device_name, "System Default");
    assert!(metadata.used_fallback_device);
}

#[test]
fn backend_surfaces_capture_start_failure_and_clears_recovery_after_restart() {
    let mut backend = AppBackend::default();
    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");

    let status = backend.capture_start_failed("No input device is available");

    assert_eq!(status.tray_state, TrayState::Error);
    assert_eq!(
        status.microphone_warning.as_deref(),
        Some("No input device is available")
    );
    assert_eq!(
        backend
            .process_audio_samples_for_test(&[0.8; 1], 100)
            .expect_err("capture should be stopped"),
        "capture session is not running"
    );
    // The failure transitions the watchdog into a pending-recovery state so
    // it keeps re-attempting starts instead of going idle.
    assert!(
        backend.mic_recovery_pending(),
        "capture_start_failed should leave recovery pending"
    );

    backend
        .start_capture_session_for_test(10)
        .expect("recovery start succeeds");

    assert!(
        !backend.mic_recovery_pending(),
        "successful start should clear recovery pending",
    );
}

#[test]
fn backend_clears_active_microphone_warning_after_healthy_audio_on_selected_device() {
    let mut backend = AppBackend::default();
    backend
        .start_capture_session_with_device(
            10,
            chrono::DateTime::<chrono::Utc>::UNIX_EPOCH,
            "default",
            "System Default",
            false,
        )
        .expect("start selected microphone capture");
    backend.set_microphone_warning(
        "Microphone has not produced audio after several recovery attempts. Try Refresh.",
    );
    assert_ne!(
        tray_runtime_presentation(&backend.settings(), &backend.app_status())
            .icon
            .rgba,
        [220, 38, 38, 255],
        "an active microphone keeps the tray usable while its warning remains visible in status",
    );

    backend
        .process_audio_frame(AudioFrame {
            samples: vec![0.8; 10],
            duration_ms: 100,
            captured_at: chrono::DateTime::<chrono::Utc>::UNIX_EPOCH,
        })
        .expect("healthy audio frame");

    let status = backend.app_status();
    assert!(
        status.microphone_warning.is_none(),
        "healthy audio on the selected microphone should clear the recoverable warning",
    );
    assert_ne!(
        tray_runtime_presentation(&backend.settings(), &status)
            .icon
            .rgba,
        [220, 38, 38, 255],
        "cleared warning should release the disconnected tray color",
    );
}

#[test]
fn backend_stop_capture_session_reports_idle_resets_levels_and_rejects_late_frames() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(wav_settings_patch(tmp.path()));
    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");
    let active_status = backend.app_status();
    assert!(active_status.live_input_active);
    assert_eq!(active_status.tray_state, TrayState::Listening);
    let live_status = backend
        .process_audio_samples_for_test(&[0.5; 1], 100)
        .expect("speech");
    assert!(live_status.level.current_dbfs > -120.0);

    let stopped_status = backend
        .stop_capture_session()
        .expect("stop capture session");

    assert!(!stopped_status.live_input_active);
    assert_eq!(stopped_status.mode, AppMode::RecordingAndTranscription);
    assert_eq!(stopped_status.tray_state, TrayState::Idle);
    assert_eq!(stopped_status.level.current_dbfs, -120.0);
    assert_eq!(stopped_status.level.peak_dbfs, -120.0);
    assert_eq!(stopped_status.level.noise_floor_dbfs, -120.0);
    assert_eq!(stopped_status.level.suggested_threshold_dbfs, -90.0);

    let error = backend
        .process_audio_samples_for_test(&[0.8; 1], 100)
        .expect_err("late frame should be rejected");
    let status = backend.app_status();

    assert_eq!(error, "capture session is not running");
    assert!(!status.live_input_active);
    assert_eq!(status.level.current_dbfs, -120.0);
    assert_eq!(status.level.peak_dbfs, -120.0);
}

#[test]
fn backend_reports_real_level_snapshot_from_processed_audio_frames() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(wav_settings_patch(tmp.path()));
    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");

    let silent_status = backend
        .process_audio_samples_for_test(&[0.0; 1], 100)
        .expect("silence");
    assert_eq!(silent_status.level.current_dbfs, -120.0);
    assert_eq!(silent_status.level.peak_dbfs, -120.0);

    let speech_status = backend
        .process_audio_samples_for_test(&[0.5; 1], 100)
        .expect("speech");
    assert!((speech_status.level.current_dbfs - -6.0206).abs() < 0.001);
    assert!((speech_status.level.peak_dbfs - -6.0206).abs() < 0.001);
    assert_eq!(speech_status.level.noise_floor_dbfs, -120.0);
    assert_eq!(speech_status.level.suggested_threshold_dbfs, -90.0);
}

#[test]
fn runtime_warning_prefers_stream_errors_over_dropped_frame_summary() {
    let mut backend = AppBackend::default();
    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");

    // Dropped frames alone keep the tray state; a stream error turns it red
    // and replaces the dropped-frame summary.
    for (stream_error, expected_tray, expected_warning) in [
        (
            None,
            TrayState::Listening,
            "Live input dropped 42 stale audio frames while processing was busy",
        ),
        (
            Some("default input stream disconnected"),
            TrayState::Error,
            "Live input stream error: default input stream disconnected",
        ),
    ] {
        let status = match stream_error {
            None => with_runtime_warning(backend.app_status(), 42),
            Some(error) => {
                with_live_runtime_warning(backend.app_status(), 42, Some(error.to_string()))
            }
        };

        assert_eq!(
            status.tray_state, expected_tray,
            "stream error {stream_error:?}"
        );
        assert_eq!(
            status.runtime_warning.as_deref(),
            Some(expected_warning),
            "stream error {stream_error:?}"
        );
    }
}

#[test]
fn backend_flushes_active_capture_and_resets_levels_when_recording_is_disabled() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(wav_settings_patch(tmp.path()));
    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");

    let mut live_status = None;
    for _ in 0..5 {
        live_status = Some(
            backend
                .process_audio_samples_for_test(&[0.8; 1], 100)
                .expect("speech"),
        );
    }
    assert!(live_status.expect("live status").level.current_dbfs > -120.0);

    backend.update_settings(SettingsPatch {
        recording_enabled: Some(false),
        ..SettingsPatch::default()
    });

    let status = backend.app_status();
    assert_eq!(status.tray_state, TrayState::Idle);
    assert!(!status.live_input_active);
    assert_eq!(backend.queue_snapshot().pending_count, 1);
    assert_eq!(status.level.current_dbfs, -120.0);
    assert_eq!(status.level.peak_dbfs, -120.0);
    assert_eq!(status.level.noise_floor_dbfs, -120.0);
    assert_eq!(status.level.suggested_threshold_dbfs, -90.0);
}

#[test]
fn backend_queues_active_capture_started_before_transcription_is_disabled() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(wav_settings_patch(tmp.path()));
    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");

    for _ in 0..5 {
        backend
            .process_audio_samples_for_test(&[0.8; 1], 100)
            .expect("speech");
    }

    backend.update_settings(SettingsPatch {
        transcription_enabled: Some(false),
        ..SettingsPatch::default()
    });

    let (dir, stem) = epoch_local_path_parts();
    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 1);
    assert!(
        snapshot.jobs[0]
            .audio_path
            .ends_with(format!("{dir}/{stem}.wav"))
    );
}

#[test]
fn backend_restarting_capture_session_flushes_active_chunk() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(wav_settings_patch(tmp.path()));
    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");

    for _ in 0..5 {
        backend
            .process_audio_samples_for_test(&[0.8; 1], 100)
            .expect("speech");
    }

    backend
        .start_capture_session_with_device(
            10,
            chrono::DateTime::<chrono::Utc>::UNIX_EPOCH,
            "input-1-usb",
            "USB Mic",
            false,
        )
        .expect("restart capture session");

    let (dir, stem) = epoch_local_path_parts();
    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 1);
    assert!(
        snapshot.jobs[0]
            .audio_path
            .ends_with(format!("{dir}/{stem}.wav"))
    );
    let status = backend.app_status();
    assert!(status.live_input_active);
    assert_eq!(status.active_microphone, "USB Mic");
}

#[test]
fn backend_logs_backfilled_jobs_when_enqueueing_backlog() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("20260506").join("230709.wav");
    std::fs::create_dir_all(audio_path.parent().expect("audio parent")).expect("audio dir");
    std::fs::write(&audio_path, b"recorded audio").expect("audio");

    let mut backend = AppBackend::default();
    backend.attach_diagnostic_log();
    backend.update_settings(SettingsPatch {
        diagnostic_logging_enabled: Some(true),
        ..wav_settings_patch(tmp.path())
    });

    let snapshot = backend
        .enqueue_backlog(tmp.path())
        .expect("enqueue backlog");
    backend.update_settings(SettingsPatch {
        diagnostic_logging_enabled: Some(false),
        ..Default::default()
    });
    debug_log::flush(std::time::Duration::from_secs(2));

    assert!(!debug_log::enabled());
    assert_eq!(snapshot.pending_count, 1);
    let log_path = debug_log::log_path_for(tmp.path(), chrono::Local::now().date_naive());
    let log = std::fs::read_to_string(log_path).expect("debug log");
    assert!(log.contains("[diagnostics] logging enabled"));
    assert!(log.contains("[settings] updated fields="));
    assert!(log.contains("diagnostic_logging_enabled"));
    assert!(log.contains("[queue] state=backfilled"));
    assert!(log.contains("job_id=1"));
    assert!(log.contains("model=tiny-asr"));
    assert!(
        log.contains("20260506/230709.wav") || log.contains("20260506\\230709.wav")
    );
}

#[test]
fn update_drain_leaves_resumable_and_imported_jobs_for_the_relaunch() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    write_ready_local_model(&model_directory, "whisper-medium");
    let day = tmp.path().join("20260506");
    std::fs::create_dir_all(&day).expect("audio dir");
    let local_audio = day.join("230912.wav");
    let replay_audio = day.join("230913.wav");
    let imported_audio = tmp.path().join("picked").join("long-meeting.wav");
    std::fs::create_dir_all(imported_audio.parent().unwrap()).expect("picked dir");
    for path in [&local_audio, &replay_audio, &imported_audio] {
        std::fs::write(path, b"audio").expect("audio");
    }
    // Live chunks recorded before sidecars had a `source` field.
    let mut legacy: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/live-transcript.json")).expect("fixture");
    legacy.as_object_mut().expect("sidecar").remove("source");
    for path in [&local_audio, &replay_audio] {
        std::fs::write(path.with_extension("json"), legacy.to_string()).expect("legacy sidecar");
    }
    let mut backend = AppBackend::load_from_dir(tmp.path()).expect("backend");
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".to_string()),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&local_audio, Some("whisper-medium".to_string()));
    backend.enqueue_audio_file(&replay_audio, Some("soniox-realtime-v5".to_string()));
    let replay_id = backend
        .queue_snapshot()
        .jobs
        .iter()
        .find(|job| job.audio_path == replay_audio)
        .expect("replay job")
        .id;
    backend
        .finish_transcription_job(TranscriptionJobOutcome::failed(replay_id, "old failure"))
        .expect("fail replay job");
    backend
        .reprocess_jobs(vec![replay_id], "soniox-realtime-v5".to_string())
        .expect("replay saved audio");
    backend.enqueue_audio_file(&imported_audio, Some("soniox-realtime-v5".to_string()));

    // Local jobs, replays of saved audio and picked files (even on a realtime
    // model, which has no live session for them) all resume after relaunch.
    assert!(!backend.has_pending_unresumable_transcription_jobs());
    assert!(
        backend
            .start_unresumable_transcription_jobs_up_to(1)
            .is_empty()
    );
    assert_eq!(backend.queue_snapshot().pending_count, 3);

    // A picked file can outlast the update's wait, so it is reported up front
    // instead of being waited for; old live chunks are simply waited for.
    let mut picked_running = false;
    for _ in 0..3 {
        assert!(!backend.is_transcribing_imported_audio());
        let started = backend.start_transcription_jobs_up_to(1);
        assert_eq!(started.len(), 1);
        if started[0].job.audio_path == imported_audio {
            picked_running = true;
            break;
        }
        assert!(!backend.is_transcribing_imported_audio());
        backend
            .finish_transcription_job(TranscriptionJobOutcome::failed(started[0].job.id, "done"))
            .expect("finish job");
    }
    assert!(picked_running);
    assert!(backend.is_transcribing_imported_audio());
}

#[test]
fn backend_starts_one_transcription_job_at_a_time() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    write_ready_local_model(&model_directory, "whisper-medium");
    let first_audio = tmp.path().join("20260506").join("230912.wav");
    let second_audio = tmp.path().join("20260506").join("230913.wav");
    let third_audio = tmp.path().join("20260506").join("230914.wav");
    std::fs::create_dir_all(first_audio.parent().unwrap()).expect("audio dir");
    std::fs::write(&first_audio, b"first").expect("first audio");
    std::fs::write(&second_audio, b"second").expect("second audio");
    std::fs::write(&third_audio, b"third").expect("third audio");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".to_string()),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&first_audio, Some("whisper-medium".to_string()));
    backend.enqueue_audio_file(&second_audio, Some("whisper-medium".to_string()));
    backend.enqueue_audio_file(&third_audio, Some("whisper-medium".to_string()));

    let started = backend.start_transcription_jobs_up_to(2);
    let snapshot = backend.queue_snapshot();

    assert_eq!(started.len(), 1);
    assert_eq!(started[0].job.audio_path, first_audio);
    assert_eq!(snapshot.running_count, 1);
    assert_eq!(snapshot.pending_count, 2);
    assert_eq!(
        snapshot
            .jobs
            .iter()
            .find(|job| job.audio_path == second_audio)
            .expect("second job")
            .status,
        wakenote::queue::QueueJobStatus::Pending
    );
    assert_eq!(
        snapshot
            .jobs
            .iter()
            .find(|job| job.audio_path == third_audio)
            .expect("third job")
            .status,
        wakenote::queue::QueueJobStatus::Pending
    );
}

#[test]
fn backend_does_not_persist_queue_for_capture_frames_without_queue_changes() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("20260506").join("230912.wav");
    std::fs::create_dir_all(audio_path.parent().unwrap()).expect("audio dir");
    std::fs::write(&audio_path, b"audio").expect("audio file");
    let mut backend = AppBackend::load_from_dir(tmp.path()).expect("load backend");
    backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));
    backend
        .start_capture_session_for_test(16_000)
        .expect("start capture");
    let queue_path = tmp.path().join("transcription-queue.json");
    let before = std::fs::metadata(&queue_path)
        .expect("queue before")
        .modified()
        .expect("mtime before");
    std::thread::sleep(Duration::from_millis(20));

    backend
        .process_audio_samples_for_test(&[0.0; 160], 10)
        .expect("silent frame");

    let after = std::fs::metadata(&queue_path)
        .expect("queue after")
        .modified()
        .expect("mtime after");
    assert_eq!(after, before);
}

#[test]
fn backend_passes_configured_transcription_language_to_worker() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("20260506").join("230913.wav");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(audio_path.parent().unwrap()).expect("audio dir");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    write_ready_local_model(&model_directory, "whisper-medium");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".to_string()),
        transcription_language: Some(TranscriptionLanguage::Ko),
        transcription_language_hints: Some(vec![
            TranscriptionLanguage::Ja,
            TranscriptionLanguage::En,
        ]),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));

    backend
        .process_next_transcription_with(StaticTranscriber {
            expected_language: TranscriptionLanguage::Ko,
            expected_language_hints: vec![TranscriptionLanguage::Ja, TranscriptionLanguage::En],
        })
        .expect("process transcription");
}

#[test]
fn backend_process_next_transcription_skips_unusable_pending_job_models() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "whisper-medium",
            "display_name": "Whisper Medium",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          },
          {
            "id": "missing-local",
            "display_name": "Missing Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");
    let missing_audio = tmp.path().join("20260506").join("missing.wav");
    let ready_audio = tmp.path().join("20260506").join("ready.wav");
    std::fs::create_dir_all(missing_audio.parent().unwrap()).expect("audio dir");
    std::fs::write(&missing_audio, b"wav bytes").expect("missing audio");
    std::fs::write(&ready_audio, b"wav bytes").expect("ready audio");
    std::fs::write(model_directory.join("whisper-medium.bin"), b"ready model")
        .expect("ready model");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".to_string()),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&missing_audio, Some("missing-local".to_string()));
    backend.enqueue_audio_file(&ready_audio, Some("whisper-medium".to_string()));

    let snapshot = backend
        .process_next_transcription_with(StaticTranscriber::default())
        .expect("process usable transcription");

    assert_eq!(snapshot.pending_count, 1);
    assert_eq!(
        snapshot
            .jobs
            .iter()
            .find(|job| job.audio_path == missing_audio)
            .expect("missing job")
            .status,
        wakenote::queue::QueueJobStatus::Pending
    );
    assert_eq!(
        snapshot
            .jobs
            .iter()
            .find(|job| job.audio_path == ready_audio)
            .expect("ready job")
            .status,
        wakenote::queue::QueueJobStatus::Completed
    );
    assert_eq!(
        std::fs::read_to_string(ready_audio.with_extension("txt")).expect("transcript"),
        "queued transcript\n"
    );
    assert!(!missing_audio.with_extension("error.txt").exists());
}

#[test]
fn backend_cancel_current_transcription_is_noop_without_running_job() {
    let mut backend = AppBackend::default();

    let snapshot = backend
        .cancel_current_transcription()
        .expect("empty queue cancel should not surface a command error");

    assert_eq!(snapshot.running_count, 0);
    assert_eq!(snapshot.pending_count, 0);
    assert_eq!(snapshot.failed_count, 0);
}

#[test]
fn backend_processes_all_pending_transcription_jobs_with_worker_loop() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let first_audio = tmp.path().join("20260506").join("231114.wav");
    let second_audio = tmp.path().join("20260506").join("231115.wav");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(first_audio.parent().unwrap()).expect("audio dir");
    std::fs::write(&first_audio, b"wav bytes").expect("first audio");
    std::fs::write(&second_audio, b"wav bytes").expect("second audio");
    write_ready_local_model(&model_directory, "whisper-medium");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".to_string()),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&first_audio, Some("whisper-medium".to_string()));
    backend.enqueue_audio_file(&second_audio, Some("whisper-medium".to_string()));

    let snapshot = backend
        .process_pending_transcriptions_with(StaticTranscriber::default())
        .expect("process pending transcriptions");

    assert_eq!(snapshot.pending_count, 0);
    assert_eq!(snapshot.failed_count, 0);
    assert!(
        snapshot
            .jobs
            .iter()
            .all(|job| job.status == wakenote::queue::QueueJobStatus::Completed)
    );
    assert_eq!(
        std::fs::read_to_string(first_audio.with_extension("txt")).expect("first transcript"),
        "queued transcript\n"
    );
    assert_eq!(
        std::fs::read_to_string(second_audio.with_extension("txt")).expect("second transcript"),
        "queued transcript\n"
    );
}

#[test]
fn backend_pending_transcription_marks_worker_errors_as_failed_jobs() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("20260506").join("231119.wav");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(audio_path.parent().unwrap()).expect("audio dir");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    std::fs::create_dir(audio_path.with_extension("txt")).expect("block transcript sidecar");
    write_ready_local_model(&model_directory, "whisper-medium");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".to_string()),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));

    let snapshot = backend
        .process_pending_transcriptions_with(StaticTranscriber::default())
        .expect("worker sidecar errors should be captured as failed jobs");

    assert_eq!(snapshot.running_count, 0);
    assert_eq!(snapshot.pending_count, 0);
    assert_eq!(snapshot.failed_count, 1);
    assert!(
        snapshot.jobs[0]
            .error
            .as_deref()
            .unwrap_or("")
            .contains("recorder error")
    );
}

#[test]
fn backend_auto_transcription_loop_respects_disabled_transcription_toggle() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("20260506").join("231216.wav");
    std::fs::create_dir_all(audio_path.parent().unwrap()).expect("audio dir");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        transcription_enabled: Some(false),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));

    let snapshot = backend
        .process_pending_transcriptions_with(StaticTranscriber::default())
        .expect("process pending transcriptions");

    assert_eq!(snapshot.pending_count, 1);
    assert_eq!(
        snapshot.jobs[0].status,
        wakenote::queue::QueueJobStatus::Pending
    );
    assert!(!audio_path.with_extension("txt").exists());
}

#[test]
fn backend_transcription_waits_without_failing_when_job_model_is_unavailable() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let local_models = tmp.path().join("models").to_string_lossy().to_string();
    for (audio_name, model_directory, model_id) in [
        ("231013.wav", local_models.as_str(), "whisper-medium"),
        (
            "231014.wav",
            "~/Library/Application Support/WakeNote/models",
            "missing-model-for-tilde-expansion",
        ),
    ] {
        let audio_path = tmp.path().join("20260506").join(audio_name);
        std::fs::create_dir_all(audio_path.parent().unwrap()).expect("audio dir");
        std::fs::write(&audio_path, b"wav bytes").expect("audio");
        let mut backend = AppBackend::default();
        backend.update_settings(SettingsPatch {
            model_directory: Some(model_directory.to_string()),
            transcription_options: Some(without_fallback()),
            ..SettingsPatch::default()
        });
        backend.enqueue_audio_file(&audio_path, Some(model_id.to_string()));

        let snapshot = backend
            .process_next_transcription()
            .expect("process transcription");

        assert_eq!(snapshot.pending_count, 1, "{model_id}");
        assert_eq!(snapshot.failed_count, 0, "{model_id}");
        assert_eq!(
            snapshot.jobs[0].status,
            wakenote::queue::QueueJobStatus::Pending,
            "{model_id}"
        );
        assert_eq!(
            backend.app_status().tray_state,
            TrayState::Idle,
            "{model_id}"
        );
        assert!(audio_path.exists(), "{model_id}");
        assert!(
            !audio_path.with_extension("error.txt").exists(),
            "{model_id}"
        );
    }
}

#[test]
fn backend_cancels_active_model_download_from_either_entry_point() {
    for entry_point in ["cancel_model_download", "cancel_current_operation"] {
        let tmp = tempfile::tempdir().expect("tempdir");
        let model_directory = tmp.path().join("models");
        let store = ModelStore::new(&model_directory);
        store
            .record_download_progress("whisper-medium", 512, Some(1024))
            .expect("record download progress");
        let mut backend = AppBackend::default();
        backend.update_settings(SettingsPatch {
            model_directory: Some(model_directory.to_string_lossy().to_string()),
            ..SettingsPatch::default()
        });

        match entry_point {
            "cancel_model_download" => {
                backend
                    .cancel_model_download("whisper-medium")
                    .expect("cancel model download");
            }
            "cancel_current_operation" => {
                backend
                    .cancel_current_operation()
                    .expect("cancel current operation");
            }
            other => unreachable!("unknown entry point {other}"),
        }

        let model = backend
            .model_registry()
            .into_iter()
            .find(|model| model.id == "whisper-medium")
            .expect("whisper medium");
        assert_eq!(model.status, ModelStatus::Error, "{entry_point}");
        assert_eq!(
            model.download_error.as_deref(),
            Some("cancelled by user"),
            "{entry_point}"
        );
    }
}

#[test]
fn backend_cancel_model_download_rejects_inactive_models() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    let error = backend
        .cancel_model_download("whisper-medium")
        .expect_err("inactive model download should not be cancelled");

    assert_eq!(error, "model whisper-medium has no active download");
    let model = backend
        .model_registry()
        .into_iter()
        .find(|model| model.id == "whisper-medium")
        .expect("whisper medium");
    assert_eq!(model.status, ModelStatus::Missing);
    assert_eq!(model.download_error, None);
}

#[test]
fn backend_prepare_model_download_marks_model_downloading_before_fetch() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "custom-local",
            "display_name": "Custom Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": "https://example.invalid/custom-local.bin",
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");

    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    let prepared = backend
        .prepare_model_download("custom-local")
        .expect("prepare download");

    assert_eq!(prepared.model.id, "custom-local");
    assert_eq!(prepared.model_directory, model_directory);
    let model = prepared
        .registry
        .iter()
        .find(|model| model.id == "custom-local")
        .expect("custom model");
    assert_eq!(model.status, ModelStatus::Downloading);
    assert_eq!(model.download_progress, Some(0));
    assert!(!model_directory.join("custom-local.bin").exists());
}

#[test]
fn backend_prepares_qwen3_asr_setup_without_a_direct_download_url() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    let prepared = backend
        .prepare_model_download("qwen3-asr-0.6b")
        .expect("prepare Qwen setup");

    assert_eq!(prepared.model.provider_runtime, "qwen3-asr");
    assert_eq!(prepared.model.download_url, None);
    assert_eq!(
        prepared
            .registry
            .iter()
            .find(|model| model.id == "qwen3-asr-0.6b")
            .expect("Qwen model")
            .status,
        ModelStatus::Downloading
    );
}

#[test]
fn backend_prepare_model_download_rejects_active_downloads() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "custom-local",
            "display_name": "Custom Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": "https://example.invalid/custom-local.bin",
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");
    ModelStore::new(&model_directory)
        .record_download_progress("custom-local", 512, Some(1024))
        .expect("record active download");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    let error = backend
        .prepare_model_download("custom-local")
        .expect_err("active download should not be prepared again");

    assert_eq!(error, "model custom-local download is already active");
}

#[test]
fn backend_download_model_rejects_active_downloads_before_fetching() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "custom-local",
            "display_name": "Custom Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": "http://127.0.0.1:9/custom-local.bin",
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");
    ModelStore::new(&model_directory)
        .record_download_progress("custom-local", 512, Some(1024))
        .expect("record active download");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    let error = backend
        .download_model("custom-local")
        .expect_err("active download should not fetch again");

    assert_eq!(error, "model custom-local download is already active");
    let model = backend
        .model_registry()
        .into_iter()
        .find(|model| model.id == "custom-local")
        .expect("custom model");
    assert_eq!(model.status, ModelStatus::Downloading);
    assert_eq!(model.download_progress, Some(50));
    assert_eq!(model.download_error, None);
}

#[test]
fn backend_prepare_model_download_rejects_installed_models() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "custom-local",
            "display_name": "Custom Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": "https://example.invalid/custom-local.bin",
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");
    std::fs::write(model_directory.join("custom-local.bin"), b"ready model").expect("model file");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    let error = backend
        .prepare_model_download("custom-local")
        .expect_err("installed model should not be prepared for download");

    assert_eq!(error, "model custom-local is already installed");
}

#[test]
fn backend_settings_ignore_unusable_selected_model_patches() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "ready-local",
            "display_name": "Ready Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          },
          {
            "id": "missing-local",
            "display_name": "Missing Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");
    std::fs::write(model_directory.join("ready-local.bin"), b"ready model").expect("ready model");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("ready-local".to_string()),
        ..SettingsPatch::default()
    });

    backend.update_settings(SettingsPatch {
        selected_model: Some("missing-local".to_string()),
        ..SettingsPatch::default()
    });
    backend.update_settings(SettingsPatch {
        selected_model: Some("unknown-model".to_string()),
        ..SettingsPatch::default()
    });

    assert_eq!(backend.settings().selected_model, "ready-local");
}

#[test]
fn backend_delete_model_rejects_active_selected_model() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "ready-local",
            "display_name": "Ready Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          },
          {
            "id": "other-local",
            "display_name": "Other Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");
    let model_path = model_directory.join("ready-local.bin");
    std::fs::write(&model_path, b"ready model").expect("ready model");
    std::fs::write(model_directory.join("other-local.bin"), b"other model").expect("other model");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("ready-local".to_string()),
        meeting_model: Some("ready-local".to_string()),
        ..SettingsPatch::default()
    });

    let error = backend
        .delete_model("ready-local")
        .expect_err("active model should not be deleted");

    assert_eq!(error, "cannot delete model ready-local while it is in use");
    assert!(model_path.exists());
    assert_eq!(backend.settings().selected_model, "ready-local");

    // Final-only typing sets the auto-type model aside, but turning it off uses that model again.
    backend.update_settings(SettingsPatch {
        selected_model: Some("other-local".to_string()),
        meeting_model: Some("other-local".to_string()),
        auto_transcript_input_enabled: Some(true),
        auto_transcript_input_model: Some("ready-local".to_string()),
        auto_transcript_input_final_only: Some(true),
        ..SettingsPatch::default()
    });
    let error = backend
        .delete_model("ready-local")
        .expect_err("the auto-type model should not be deleted while auto-type is on");
    assert_eq!(backend.settings().selected_model, "other-local");
    assert_eq!(error, "cannot delete model ready-local while it is in use");
    assert!(model_path.exists());
}

#[test]
fn auto_type_accepts_only_models_that_write_while_someone_speaks() {
    let mut backend = AppBackend::default();
    let choose = |backend: &mut AppBackend, model: &str| {
        backend.try_update_settings(SettingsPatch {
            auto_transcript_input_model: Some(model.to_string()),
            ..SettingsPatch::default()
        })
    };

    for model in ["tiny-asr", "whisper-medium", "soniox-realtime-v5"] {
        let settings = choose(&mut backend, model).expect(model);
        assert_eq!(settings.auto_transcript_input_model, model);
    }
    let error = choose(&mut backend, "custom-endpoint").expect_err("not a live model");
    assert_eq!(
        error,
        "Auto-type requires Tiny ASR, Whisper or a cloud realtime model"
    );
}

#[test]
fn backend_delete_model_rejects_active_download_models() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "custom-local",
            "display_name": "Custom Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": "https://example.invalid/custom-local.bin",
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");
    let temp_path = model_directory.join("custom-local.bin.part");
    std::fs::write(&temp_path, b"partial download").expect("partial model");
    ModelStore::new(&model_directory)
        .record_download_progress("custom-local", 512, Some(1024))
        .expect("record active download");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    let error = backend
        .delete_model("custom-local")
        .expect_err("active download should not be deleted");

    assert_eq!(error, "model custom-local download is active");
    assert!(temp_path.exists());
    let model = backend
        .model_registry()
        .into_iter()
        .find(|model| model.id == "custom-local")
        .expect("custom model");
    assert_eq!(model.status, ModelStatus::Downloading);
}

#[test]
fn backend_auto_transcription_waits_for_usable_selected_model() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "ready-local",
            "display_name": "Ready Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");
    let audio_path = tmp.path().join("20260506").join("pending.wav");
    std::fs::create_dir_all(audio_path.parent().unwrap()).expect("audio dir");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        transcription_options: Some(without_fallback()),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, Some("ready-local".to_string()));

    assert!(!backend.should_process_transcriptions());
    // `captureNotices` in src/lib/capture-notices.ts reads this sentence.
    assert_eq!(
        backend.app_status().runtime_warning.as_deref(),
        Some(
            "Transcription queue is paused: model ready-local is not installed. Open Settings > Transcription to download it."
        )
    );

    std::fs::write(model_directory.join("ready-local.bin"), b"ready model").expect("ready model");
    backend.update_settings(SettingsPatch {
        selected_model: Some("ready-local".to_string()),
        ..SettingsPatch::default()
    });

    assert!(backend.should_process_transcriptions());
}

fn without_fallback() -> TranscriptionOptions {
    TranscriptionOptions {
        fallback_model_id: None,
        ..TranscriptionOptions::default()
    }
}

#[test]
fn a_job_starts_on_the_fallback_unless_its_own_model_is_being_installed() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    write_ready_local_models(&model_directory, &["whisper-small", "whisper-medium"]);
    std::fs::remove_file(model_directory.join("whisper-medium.bin")).expect("not installed");
    let audio_path = tmp.path().join("pending.wav");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        transcription_options: Some(TranscriptionOptions {
            fallback_model_id: Some("whisper-small".into()),
            ..TranscriptionOptions::default()
        }),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));

    let store = ModelStore::new(&model_directory);
    store
        .record_download_progress("whisper-medium", 1, Some(2))
        .expect("downloading");
    assert!(!backend.should_process_transcriptions());
    assert!(backend.start_next_transcription_job().is_none());

    store
        .forget_interrupted_downloads()
        .expect("the app was restarted");
    assert!(backend.should_process_transcriptions());
    assert_eq!(backend.app_status().runtime_warning, None);
    let started = backend
        .start_next_transcription_job()
        .expect("the fallback can take the job");
    assert_eq!(started.job.model_id, "whisper-medium");
    assert_eq!(
        started.transcription_options.fallback_model_id.as_deref(),
        Some("whisper-small")
    );
}

#[test]
fn a_restart_forgets_the_downloads_it_interrupted() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    write_ready_local_models(&model_directory, &["whisper-small"]);
    let store = ModelStore::new(&model_directory);
    store
        .record_download_progress("whisper-small", 1, Some(2))
        .expect("downloading");
    std::fs::write(
        tmp.path().join("settings.json"),
        serde_json::json!({ "model_directory": model_directory }).to_string(),
    )
    .expect("settings");

    AppBackend::load_from_dir(tmp.path()).expect("backend");

    let state = store.load_download_state().expect("download state");
    assert!(state.downloads.is_empty());
}

#[test]
fn a_retry_uses_the_fallback_chosen_by_then() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    write_ready_local_models(&model_directory, &["whisper-small", "whisper-medium"]);
    let audio_path = tmp.path().join("failed.wav");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        transcription_options: Some(without_fallback()),
        ..SettingsPatch::default()
    });
    let id = backend
        .enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()))
        .jobs[0]
        .id;
    backend.start_next_transcription_job().expect("first run");
    backend
        .finish_transcription_job(TranscriptionJobOutcome::failed(id, "no context"))
        .expect("fail job");
    backend.update_settings(SettingsPatch {
        transcription_options: Some(TranscriptionOptions {
            fallback_model_id: Some("whisper-small".into()),
            ..TranscriptionOptions::default()
        }),
        ..SettingsPatch::default()
    });

    backend.retry_job(id).expect("retry");
    let started = backend.start_next_transcription_job().expect("second run");
    assert_eq!(
        started.transcription_options.fallback_model_id.as_deref(),
        Some("whisper-small")
    );
}

#[test]
fn backend_auto_transcription_waits_for_pending_job_model_readiness() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "ready-local",
            "display_name": "Ready Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          },
          {
            "id": "missing-local",
            "display_name": "Missing Local",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 42,
            "languages": ["en"],
            "speed_score": 7,
            "accuracy_score": 6,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");
    let audio_path = tmp.path().join("20260506").join("pending.wav");
    std::fs::create_dir_all(audio_path.parent().unwrap()).expect("audio dir");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    std::fs::write(model_directory.join("ready-local.bin"), b"ready model").expect("ready model");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("ready-local".to_string()),
        transcription_options: Some(without_fallback()),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, Some("missing-local".to_string()));

    assert!(!backend.should_process_transcriptions());
    assert!(backend.start_next_transcription_job().is_none());

    std::fs::write(model_directory.join("missing-local.bin"), b"ready model").expect("ready model");

    assert!(backend.should_process_transcriptions());
    let started = backend
        .start_next_transcription_job()
        .expect("ready job should start");
    assert_eq!(started.job.model_id, "missing-local");
}

#[test]
fn tray_presentation_uses_voice_capture_colors_for_active_states() {
    assert_eq!(
        tray_presentation_for_state(TrayState::Idle).rgba,
        [0, 0, 0, 255]
    );
    assert_eq!(
        tray_presentation_for_state(TrayState::Listening).rgba,
        [0, 0, 0, 255]
    );
    assert_eq!(
        tray_presentation_for_state(TrayState::Recording).rgba,
        [22, 163, 74, 255]
    );
    assert_eq!(
        tray_presentation_for_state(TrayState::Transcribing).rgba,
        [217, 119, 6, 255]
    );
    assert_eq!(
        tray_presentation_for_state(TrayState::Recording).tooltip,
        ["WakeNote: Recording", "WakeNote: 녹음 중"]
    );
}

#[test]
fn tray_runtime_presentation_uses_red_for_runtime_failures() {
    let mut backend = AppBackend::default();
    let normal = tray_runtime_presentation(&backend.settings(), &backend.app_status());
    assert_eq!(normal.icon.rgba, [0, 0, 0, 255]);

    backend.capture_start_failed("Microphone unavailable: BY-V disconnected");
    let mic_failure = tray_runtime_presentation(&backend.settings(), &backend.app_status());
    assert_eq!(mic_failure.icon.rgba, [220, 38, 38, 255]);

    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("missing.wav");
    std::fs::write(&audio_path, b"audio").expect("audio file");
    let mut queue_failure = AppBackend::load_from_dir(tmp.path()).expect("backend");
    let snapshot =
        queue_failure.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));
    let job_id = snapshot.jobs.last().expect("queued job").id;
    queue_failure
        .finish_transcription_job(TranscriptionJobOutcome::failed(
            job_id,
            "transcription failed",
        ))
        .expect("fail queue job");
    let queue_failure_presentation =
        tray_runtime_presentation(&queue_failure.settings(), &queue_failure.app_status());
    assert_eq!(queue_failure_presentation.icon.rgba, [220, 38, 38, 255]);
}

#[test]
fn resolved_attention_history_does_not_hold_tray_in_error() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("failed.wav");
    std::fs::write(&audio_path, b"audio").expect("audio file");
    let mut backend = AppBackend::load_from_dir(tmp.path()).expect("backend");
    let snapshot = backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));
    let job_id = snapshot.jobs.last().expect("queued job").id;

    backend
        .finish_transcription_job(TranscriptionJobOutcome::failed(job_id, "first failure"))
        .expect("fail queue job");
    assert_eq!(backend.app_status().tray_state, TrayState::Error);

    let resolved = backend.mark_all_activity_read();
    assert_eq!(resolved.failed_count, 1);
    assert!(resolved.jobs.last().expect("resolved job").is_read);
    assert_ne!(backend.app_status().tray_state, TrayState::Error);

    backend.retry_job(job_id).expect("retry job");
    backend
        .finish_transcription_job(TranscriptionJobOutcome::failed(job_id, "second failure"))
        .expect("fail retried job");
    assert!(
        !backend
            .queue_snapshot()
            .jobs
            .last()
            .expect("failed job")
            .is_read
    );
    assert_eq!(backend.app_status().tray_state, TrayState::Error);
}

#[test]
fn non_actionable_activity_is_discarded_without_turning_the_backend_tray_red() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("empty.wav");
    std::fs::write(&audio_path, b"audio").expect("audio file");
    let mut backend = AppBackend::load_from_dir(tmp.path()).expect("backend");
    let job_id = backend
        .enqueue_audio_file(&audio_path, Some("openai-gpt-transcribe".to_string()))
        .jobs
        .last()
        .expect("queued job")
        .id;

    backend
        .finish_transcription_job(TranscriptionJobOutcome::failed_with_issue(
            job_id,
            QueueJobIssue::warning(
                QueueIssueCode::EmptyTranscript,
                "OpenAI returned an empty transcript",
            ),
        ))
        .expect("warning outcome");

    assert!(backend.queue_snapshot().jobs.is_empty());
    assert_ne!(backend.app_status().tray_state, TrayState::Error);
}

#[test]
fn tray_state_prioritizes_errors_then_transcribing_then_active_recording() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_dir = tmp.path().join("models");
    write_ready_local_model(&model_dir, "whisper-medium");
    let audio_path = tmp.path().join("recording.wav");
    std::fs::write(&audio_path, b"audio").expect("audio");
    let mut backend = AppBackend::load_from_dir(tmp.path()).expect("backend");
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_dir.to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        transcription_enabled: Some(true),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));
    let started = backend.start_next_transcription_job();
    assert!(started.is_some());
    assert_eq!(backend.app_status().tray_state, TrayState::Transcribing);

    backend
        .start_capture_session_for_test(10)
        .expect("start capture session");
    for _ in 0..2 {
        backend
            .process_audio_samples_for_test(&[0.8], 100)
            .expect("speech");
    }
    assert_eq!(
        backend.app_status().tray_state,
        TrayState::Transcribing,
        "transcribing should outrank active recording"
    );

    backend.capture_start_failed("Microphone unavailable");
    assert_eq!(
        backend.app_status().tray_state,
        TrayState::Error,
        "fatal runtime errors should outrank transcribing and recording"
    );
}

#[test]
fn tray_icon_image_draws_centered_half_size_circle() {
    let presentation = tray_presentation_for_state(TrayState::Listening);
    let image = tray_icon_image_for_presentation(presentation);

    assert_eq!(image.width, 64);
    assert_eq!(image.height, 64);
    assert_eq!(image.rgba.len(), (64 * 64 * 4) as usize);

    let center = ((32 * image.width + 32) * 4) as usize;
    assert_eq!(&image.rgba[center..center + 4], &[0, 0, 0, 255]);
    let corner = 0;
    assert_eq!(&image.rgba[corner..corner + 4], &[0, 0, 0, 0]);

    let filled_pixels = image
        .rgba
        .chunks_exact(4)
        .filter(|pixel| pixel[3] > 0)
        .count();
    assert!(
        (760..=860).contains(&filled_pixels),
        "32px diameter circle should fill roughly half-size area, got {filled_pixels}"
    );
}

#[test]
fn tray_runtime_presentation_respects_show_tray_icon_setting() {
    let mut backend = AppBackend::default();

    let visible = tray_runtime_presentation(&backend.settings(), &backend.app_status());
    assert!(visible.visible);
    assert_eq!(visible.icon.tooltip[0], "WakeNote: Idle");

    backend.update_settings(SettingsPatch {
        show_tray_icon: Some(false),
        ..SettingsPatch::default()
    });

    let hidden = tray_runtime_presentation(&backend.settings(), &backend.app_status());
    assert!(!hidden.visible);
    assert_eq!(hidden.icon.tooltip[0], "WakeNote: Idle");
}

#[test]
fn tray_level_title_appears_only_when_enabled_visible_and_listening() {
    let mut backend = AppBackend::default();
    let mut status = backend.app_status();
    status.live_input_active = true;
    status.level.current_dbfs = -41.6;

    assert_eq!(tray_level_title(&backend.settings(), &status), None);

    backend.update_settings(SettingsPatch {
        show_menu_bar_level: Some(true),
        ..SettingsPatch::default()
    });
    assert_eq!(
        tray_level_title(&backend.settings(), &status).as_deref(),
        Some("\u{2007}\u{2212}42 dB")
    );

    // Without the unit only the four fixed-width cells remain.
    backend.update_settings(SettingsPatch {
        show_menu_bar_level_unit: Some(false),
        ..SettingsPatch::default()
    });
    assert_eq!(
        tray_level_title(&backend.settings(), &status).as_deref(),
        Some("\u{2007}\u{2212}42")
    );

    status.live_input_active = false;
    assert_eq!(tray_level_title(&backend.settings(), &status), None);

    status.live_input_active = true;
    backend.update_settings(SettingsPatch {
        show_tray_icon: Some(false),
        ..SettingsPatch::default()
    });
    assert_eq!(tray_level_title(&backend.settings(), &status), None);
}

#[test]
fn colored_level_replaces_the_dot_only_while_a_level_shows() {
    let mut backend = AppBackend::default();
    let mut status = backend.app_status();
    status.live_input_active = true;
    backend.update_settings(SettingsPatch {
        show_menu_bar_level: Some(true),
        ..SettingsPatch::default()
    });
    assert!(!tray_level_replaces_icon(&backend.settings(), &status));

    backend.update_settings(SettingsPatch {
        menu_bar_level_colored: Some(true),
        ..SettingsPatch::default()
    });
    assert!(tray_level_replaces_icon(&backend.settings(), &status));

    // Without a level the dot comes back, so the menu bar item never goes empty.
    status.live_input_active = false;
    assert!(!tray_level_replaces_icon(&backend.settings(), &status));

    assert_eq!(
        tray_level_color(tray_presentation_for_state(TrayState::Listening)),
        None
    );
    assert_eq!(
        tray_level_color(tray_presentation_for_state(TrayState::Recording)),
        Some([22, 163, 74])
    );
    assert_eq!(
        tray_level_color(tray_presentation_for_state(TrayState::Transcribing)),
        Some([217, 119, 6])
    );
    assert_eq!(
        tray_level_color(tray_presentation_for_state(TrayState::Error)),
        Some([220, 38, 38])
    );
}

#[test]
fn tray_level_keeps_a_steady_width_and_clamps_to_the_dbfs_range() {
    assert_eq!(format_tray_level(-41.6, true), "\u{2007}\u{2212}42 dB");
    assert_eq!(
        format_tray_level(-5.2, true),
        "\u{2007}\u{2007}\u{2212}5 dB"
    );
    assert_eq!(
        format_tray_level(-0.2, true),
        "\u{2007}\u{2007}\u{2007}0 dB"
    );
    assert_eq!(format_tray_level(3.0, true), "\u{2007}\u{2007}\u{2007}0 dB");
    assert_eq!(format_tray_level(-150.0, true), "\u{2212}120 dB");
    assert_eq!(format_tray_level(f32::NAN, true), "\u{2212}120 dB");

    // Every reading is four digit-wide cells, so 2- and 3-digit levels line up.
    for dbfs in -120..=0 {
        let readout = format_tray_level(dbfs as f32, true);
        let number = readout.strip_suffix(" dB").expect("unit");
        assert_eq!(number.chars().count(), 4, "{readout:?}");
        assert!(
            number
                .chars()
                .all(|ch| ch.is_ascii_digit() || ch == '\u{2007}' || ch == '\u{2212}'),
            "{readout:?}"
        );
    }
}

#[test]
fn tray_menu_presentation_reflects_current_settings_and_status() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    std::fs::create_dir_all(&model_directory).expect("model dir");
    std::fs::write(
        model_directory.join("model-registry.json"),
        r#"[
          {
            "id": "whisper-small",
            "display_name": "Whisper Small",
            "engine": "whisper.cpp",
            "provider_runtime": "whisper-rs",
            "download_url": null,
            "checksum_sha256": null,
            "size_mb": 75,
            "languages": ["ko", "en", "multi"],
            "speed_score": 9,
            "accuracy_score": 4,
            "offline": true
          }
        ]"#,
    )
    .expect("registry json");
    std::fs::write(model_directory.join("whisper-small.bin"), b"ready model").expect("ready model");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        app_language: Some(AppLanguage::En),
        model_directory: Some(model_directory.to_string_lossy().to_string()),
        selected_model: Some("whisper-small".to_string()),
        selected_microphone_label: Some("USB Mic".to_string()),
        threshold_dbfs: Some(-37.0),
        transcription_enabled: Some(false),
        show_floating_overlay: Some(true),
        pause_all: Some(true),
        ..SettingsPatch::default()
    });

    let menu = tray_menu_presentation(
        &backend.settings(),
        &backend.app_status(),
        DictationStage::Idle,
    );

    assert_eq!(menu.status_text, "Paused");
    assert_eq!(menu.pause_text, "Resume All");
    assert_eq!(menu.model_text, "Model: whisper-small");
    assert_eq!(menu.microphone_text, "Microphone: USB Mic");
    assert_eq!(menu.threshold_text, "Threshold: -37 dBFS");
}

#[test]
fn tray_menu_is_korean_except_for_names() {
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        app_language: Some(AppLanguage::Ko),
        recording_enabled: Some(true),
        dictation_enabled: Some(false),
        dictation_mode: Some("business".into()),
        dictation_translation_language: Some(serde_json::from_value("en".into()).unwrap()),
        dictation_translation_enabled: Some(true),
        custom_modes: Some(vec![
            serde_json::from_value(
                serde_json::json!({ "id": "mine", "name": "Standup", "prompt": "Short" }),
            )
            .unwrap(),
        ]),
        threshold_dbfs: Some(-37.0),
        ..SettingsPatch::default()
    });
    let settings = backend.settings();
    let menu = tray_menu_presentation(&settings, &backend.app_status(), DictationStage::Recording);

    assert_eq!(menu.status_text, "받아쓰기 녹음 중");
    assert_eq!(menu.recording.text, "녹음: 켜짐");
    assert_eq!(menu.dictation.text, "받아쓰기: 꺼짐");
    assert_eq!(menu.output_mode_text, "출력 모드: 비즈니스");
    assert_eq!(menu.dictation_translation.text, "받아쓰기 번역(영어): 켜짐");
    assert_eq!(menu.microphone_text, "마이크: 시스템 기본값");
    assert_eq!(menu.threshold_text, "기준선: -37 dBFS");
    assert_eq!(menu.pause_text, "모두 일시 정지");
    assert_eq!(menu.cancel_text, "받아쓰기 취소");
    let names = menu
        .output_modes
        .iter()
        .map(|mode| mode.name.as_str())
        .collect::<Vec<_>>();
    assert_eq!(names.first(), Some(&"말한 그대로"));
    assert_eq!(names.last(), Some(&"Standup"));
}

#[test]
fn tray_toggles_say_on_exactly_when_they_are_checked() {
    let mut backend = AppBackend::default();
    for on in [true, false] {
        backend.update_settings(SettingsPatch {
            app_language: Some(AppLanguage::En),
            recording_enabled: Some(on),
            transcription_enabled: Some(on),
            show_floating_overlay: Some(on),
            auto_transcript_input_enabled: Some(on),
            dictation_enabled: Some(on),
            ..SettingsPatch::default()
        });
        let menu = tray_menu_presentation(
            &backend.settings(),
            &backend.app_status(),
            DictationStage::Idle,
        );
        for (toggle, name) in [
            (menu.recording, "Recording"),
            (menu.transcription, "Transcription"),
            (menu.subtitles, "Subtitles"),
            (menu.auto_type, "Auto-type"),
            (menu.dictation, "Dictation"),
        ] {
            assert_eq!(toggle.checked, on, "{name}");
            let state = if on { "On" } else { "Off" };
            assert_eq!(toggle.text, format!("{name}: {state}"));
        }
        assert_eq!(menu.pause_text, "Pause All");
    }
}

#[test]
fn tray_translation_names_the_language_and_follows_the_setting() {
    let mut backend = AppBackend::default();
    for (on, language, text) in [
        (false, "en", "Translate Dictation to English: Off"),
        (true, "ja", "Translate Dictation to Japanese: On"),
    ] {
        backend.update_settings(SettingsPatch {
            app_language: Some(AppLanguage::En),
            dictation_translation_enabled: Some(on),
            dictation_translation_language: Some(serde_json::from_value(language.into()).unwrap()),
            ..SettingsPatch::default()
        });
        let menu = tray_menu_presentation(
            &backend.settings(),
            &backend.app_status(),
            DictationStage::Idle,
        );
        assert_eq!(menu.dictation_translation.checked, on);
        assert_eq!(menu.dictation_translation.text, text);
    }
}

#[test]
fn tray_lists_the_output_modes_with_the_shortcuts_that_work_now() {
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        app_language: Some(AppLanguage::En),
        dictation_mode: Some("business".into()),
        mode_shortcuts: Some([("robot".to_string(), "ctrl+alt+r".to_string())].into()),
        dictation_enabled: Some(true),
        ..SettingsPatch::default()
    });
    let menu = |backend: &AppBackend| {
        tray_menu_presentation(
            &backend.settings(),
            &backend.app_status(),
            DictationStage::Idle,
        )
    };
    let on = menu(&backend);
    assert_eq!(on.output_mode_text, "Output Mode: Business");
    assert_eq!(on.output_modes.len(), 10);
    for mode in &on.output_modes {
        assert_eq!(mode.selected, mode.id == "business");
        let shortcut = (mode.id == "robot").then_some("ctrl+alt+r");
        assert_eq!(mode.shortcut.as_deref(), shortcut);
    }
    assert_eq!(on.next_mode_shortcut.as_deref(), Some("ctrl+alt+m"));

    backend.update_settings(SettingsPatch {
        app_language: Some(AppLanguage::En),
        dictation_enabled: Some(false),
        ..SettingsPatch::default()
    });
    let off = menu(&backend);
    assert_eq!(off.next_mode_shortcut, None);
    assert!(off.output_modes.iter().all(|mode| mode.shortcut.is_none()));
}

#[test]
fn tray_cancel_names_what_it_stops_and_is_disabled_without_work() {
    let backend = AppBackend::default();
    let settings = AppSettings {
        app_language: AppLanguage::En,
        ..backend.settings()
    };
    let mut status = backend.app_status();
    for (stage, running, status_text, text, enabled) in [
        (DictationStage::Idle, 0, None, "Cancel Transcription", false),
        (DictationStage::Idle, 1, None, "Cancel Transcription", true),
        (
            DictationStage::Recording,
            1,
            Some("Dictation recording"),
            "Cancel Dictation",
            true,
        ),
    ] {
        status.queue.running_count = running;
        let menu = tray_menu_presentation(&settings, &status, stage);
        assert_eq!(
            (menu.cancel_text, menu.cancel_enabled),
            (text, enabled),
            "{stage:?} running={running}"
        );
        if let Some(expected) = status_text {
            assert_eq!(menu.status_text, expected);
        }
    }
}

#[test]
fn reveal_save_folder_request_uses_current_save_root() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let home = wakenote::host::user_home_dir().expect("a home directory should be set for path expansion tests");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });

    let request = reveal_save_folder_request(&backend.settings());

    assert_eq!(request.program, wakenote::host::file_manager_program());
    assert_eq!(request.path, tmp.path());

    backend.update_settings(SettingsPatch {
        save_root: Some("~/Documents/WakeNote".to_string()),
        ..SettingsPatch::default()
    });
    let request = reveal_save_folder_request(&backend.settings());

    assert_eq!(request.path, PathBuf::from(home).join("Documents/WakeNote"));
}

#[test]
fn open_containing_folder_request_reveals_an_existing_file_in_finder() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let day_dir = tmp.path().join("20260611");
    std::fs::create_dir_all(&day_dir).expect("day dir");
    let transcript_path = day_dir.join("024304-youtube.txt");
    std::fs::write(&transcript_path, b"transcript").expect("transcript");

    let request = open_containing_folder_request(&transcript_path).expect("folder request");

    assert_eq!(request.program, wakenote::host::file_manager_program());
    assert_eq!(request.path, transcript_path);
    assert!(request.reveal);
}

#[test]
fn main_window_close_hides_settings_to_support_tray_only_mode() {
    assert_eq!(
        main_window_close_action("main"),
        MainWindowCloseAction::HideToTray
    );
    assert_eq!(
        main_window_close_action("secondary"),
        MainWindowCloseAction::AllowClose
    );
}

#[test]
fn system_capture_session_lifecycle_reports_active_and_tray_state() {
    let mut backend = AppBackend::default();
    assert!(!backend.is_system_capturing());

    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();
    let status = backend
        .start_system_capture_session(
            16_000,
            base_time,
            "Google Chrome".into(),
            "youtube".into(),
            "youtube".into(),
        )
        .expect("start system capture session");
    assert!(backend.is_system_capturing());
    // A session that has not received audio is not recording yet.
    assert_eq!(status.tray_state, TrayState::Idle);
    assert_eq!(backend.app_status().tray_state, TrayState::Idle);

    backend
        .stop_system_capture_session()
        .expect("stop system capture session");
    assert!(!backend.is_system_capturing());
}

#[test]
fn system_capture_session_reports_recording_tray_state() {
    let mut backend = AppBackend::default();
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();

    backend.update_settings(SettingsPatch {
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        pre_roll_ms: Some(0),
        ..SettingsPatch::default()
    });
    backend
        .start_system_capture_session(
            16_000,
            base_time,
            "Google Chrome".into(),
            "youtube".into(),
            "youtube".into(),
        )
        .expect("start system capture session");
    let status = backend
        .process_system_audio_frame(AudioFrame {
            samples: vec![0.8; 1_600],
            duration_ms: 100,
            captured_at: base_time + chrono::Duration::milliseconds(100),
        })
        .expect("system audio frame");

    assert_eq!(status.tray_state, TrayState::Recording);
    assert_eq!(backend.app_status().tray_state, TrayState::Recording);
}

#[test]
fn a_call_stays_alive_only_while_someone_is_heard() {
    let hold = Duration::from_secs(20);
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        transcription_enabled: Some(false),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();
    let frame = |level: f32, offset_ms: i64| AudioFrame {
        samples: vec![level; 1_600],
        duration_ms: 100,
        captured_at: base_time + chrono::Duration::milliseconds(offset_ms),
    };
    // Reads the state as if `hold` had already passed since `heard_by`.
    let heard_since = |backend: &AppBackend, heard_by: Instant| {
        backend.has_recent_call_sound(heard_by + hold + Duration::from_millis(1), hold)
    };

    backend
        .start_system_capture_session(
            16_000,
            base_time,
            "Google Chrome".into(),
            "meet".into(),
            "meet".into(),
        )
        .expect("start system capture session");
    assert!(backend.has_recent_call_sound(Instant::now(), hold));

    std::thread::sleep(Duration::from_millis(5));
    let started = Instant::now();
    backend
        .process_system_audio_frame(frame(0.0, 100))
        .expect("silent frame");
    assert!(!heard_since(&backend, started), "silence is not a sound");

    std::thread::sleep(Duration::from_millis(5));
    backend
        .process_system_audio_frame(frame(0.1, 200))
        .expect("audible frame");
    assert!(heard_since(&backend, started), "app sound counts");

    backend
        .start_capture_session(16_000, base_time)
        .expect("start microphone");
    for index in 0..20 {
        backend
            .process_audio_frame(frame(0.2, 300 + index * 100))
            .expect("microphone frame");
    }
    std::thread::sleep(Duration::from_millis(5));
    let speaking = Instant::now();
    std::thread::sleep(Duration::from_millis(5));
    backend
        .process_system_audio_frame(frame(0.0, 2_400))
        .expect("silent frame while speaking");
    assert!(heard_since(&backend, speaking), "microphone speech counts");

    backend
        .stop_system_capture_session()
        .expect("stop system capture session");
    assert!(!backend.has_recent_call_sound(Instant::now(), hold));
}

#[test]
fn meet_system_capture_writes_continuous_meeting_record_on_stop() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        transcription_enabled: Some(false),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();

    backend
        .start_system_capture_session(
            16_000,
            base_time,
            "Google Chrome".into(),
            "meet".into(),
            "meet".into(),
        )
        .expect("start meet system capture");
    for end_ms in [100, 200, 300] {
        backend
            .process_system_audio_frame(AudioFrame {
                samples: vec![0.5; 1_600],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(end_ms),
            })
            .expect("meet audio frame");
    }
    assert!(list_meetings(tmp.path()).is_empty());

    backend
        .stop_system_capture_session()
        .expect("stop meet system capture");

    let meetings = list_meetings(tmp.path());
    assert_eq!(meetings.len(), 1);
    assert_eq!(meetings[0].status, MeetingStatus::Recorded);
    assert_eq!(meetings[0].duration_ms, 300);
    assert_eq!(meetings[0].source_filename, "Microphone + System Audio");
    let finished = backend.take_finished_system_meetings();
    assert_eq!(finished.len(), 1);
    assert_eq!(finished[0].id, meetings[0].id);
    assert_eq!(finished[0].status, MeetingStatus::Recorded);
    assert!(backend.take_finished_system_meetings().is_empty());

    let detail = meeting_detail(tmp.path(), &meetings[0].id).expect("meeting detail");
    assert_eq!(detail.record.audio_file, "audio.m4a");
    assert_eq!(detail.record.audio_format, "m4a");
    assert_eq!(detail.record.model_id, "tiny-asr");
    assert_eq!(detail.record.duration_ms, 300);
    assert!(std::path::Path::new(&detail.audio_path).is_file());
}

#[test]
fn automatic_meeting_capture_accepts_primary_microphone_without_system_frames() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        transcription_enabled: Some(false),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 13, 0, 0).unwrap();
    backend
        .start_capture_session_with_device(16_000, base_time, "primary", "Primary", false)
        .expect("start primary capture");
    backend
        .start_system_capture_session(
            16_000,
            base_time,
            "Google Chrome".into(),
            "meet".into(),
            "meet".into(),
        )
        .expect("start automatic meeting");
    backend
        .process_audio_frame(AudioFrame {
            samples: vec![0.4; 1_600],
            duration_ms: 100,
            captured_at: base_time + chrono::Duration::milliseconds(100),
        })
        .expect("primary microphone frame");
    backend
        .stop_system_capture_session()
        .expect("stop automatic meeting");

    let meetings = list_meetings(tmp.path());
    assert_eq!(meetings.len(), 1);
    assert_eq!(meetings[0].status, MeetingStatus::Recorded);
    assert_eq!(meetings[0].duration_ms, 100);
    assert_eq!(backend.take_finished_system_meetings().len(), 1);
}

#[test]
fn automatic_meeting_capture_ignores_stale_generation_frames() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        transcription_enabled: Some(false),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 14, 0, 0).unwrap();
    backend
        .start_system_capture_session(
            16_000,
            base_time,
            "Google Chrome".into(),
            "meet".into(),
            "meet".into(),
        )
        .expect("start first meeting");
    let stale_generation = backend
        .active_system_meeting_generation()
        .expect("first generation");
    backend
        .stop_system_capture_session()
        .expect("stop empty first meeting");
    backend
        .start_system_capture_session(
            16_000,
            base_time + chrono::Duration::seconds(1),
            "Google Chrome".into(),
            "meet".into(),
            "meet".into(),
        )
        .expect("start second meeting");
    let active_generation = backend
        .active_system_meeting_generation()
        .expect("second generation");
    assert_ne!(stale_generation, active_generation);

    backend
        .process_system_audio_frame_for_generation(
            Some(stale_generation),
            AudioFrame {
                samples: vec![0.8; 1_600],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(1_500),
            },
        )
        .expect("stale live frame remains non-fatal");
    backend
        .process_system_audio_frame_for_generation(
            Some(active_generation),
            AudioFrame {
                samples: vec![0.2; 1_600],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(1_000),
            },
        )
        .expect("active meeting frame");
    backend
        .stop_system_capture_session()
        .expect("stop second meeting");

    let meetings = list_meetings(tmp.path());
    assert_eq!(meetings.len(), 1);
    assert_eq!(meetings[0].duration_ms, 100);
}

#[test]
fn zoom_records_a_meeting_but_youtube_remains_live_only() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        transcription_enabled: Some(false),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 15, 0, 0).unwrap();

    for (source_id, app_name) in [("youtube", "Safari"), ("zoom", "zoom.us")] {
        backend
            .start_system_capture_session(
                16_000,
                base_time,
                app_name.into(),
                source_id.into(),
                source_id.into(),
            )
            .expect("start source capture");
        backend
            .process_system_audio_frame(AudioFrame {
                samples: vec![0.3; 1_600],
                duration_ms: 100,
                captured_at: base_time + chrono::Duration::milliseconds(100),
            })
            .expect("source frame");
        backend
            .stop_system_capture_session()
            .expect("stop source capture");
    }

    let meetings = list_meetings(tmp.path());
    assert_eq!(meetings.len(), 1);
    assert_eq!(meetings[0].title, "Zoom");
}

#[test]
fn finished_meet_record_keeps_capture_time_root_after_settings_change() {
    let first_root = tempfile::tempdir().expect("first root");
    let second_root = tempfile::tempdir().expect("second root");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(first_root.path().to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".into()),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();
    backend
        .start_system_capture_session(
            16_000,
            base_time,
            "Google Chrome".into(),
            "meet".into(),
            "meet".into(),
        )
        .expect("start meet system capture");
    backend
        .process_system_audio_frame(AudioFrame {
            samples: vec![0.5; 1_600],
            duration_ms: 100,
            captured_at: base_time + chrono::Duration::milliseconds(100),
        })
        .expect("meet frame");

    backend.update_settings(SettingsPatch {
        save_root: Some(second_root.path().to_string_lossy().to_string()),
        ..SettingsPatch::default()
    });
    backend
        .stop_system_capture_session()
        .expect("stop meet system capture");

    let finished = backend.take_finished_system_meetings();
    assert_eq!(finished.len(), 1);
    assert_eq!(list_meetings(first_root.path()).len(), 1);
    assert!(list_meetings(second_root.path()).is_empty());
}

#[test]
fn meet_system_capture_without_audio_discards_empty_meeting_record_on_stop() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        save_root: Some(tmp.path().to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        transcription_enabled: Some(false),
        ..SettingsPatch::default()
    });
    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();

    backend
        .start_system_capture_session(
            10,
            base_time,
            "Google Chrome".into(),
            "meet".into(),
            "meet".into(),
        )
        .expect("start meet system capture");
    backend
        .stop_system_capture_session()
        .expect("stop empty meet system capture");

    assert!(list_meetings(tmp.path()).is_empty());
    assert!(backend.take_finished_system_meetings().is_empty());
}

#[test]
fn sync_system_capture_settings_keeps_session_and_is_noop_without_one() {
    let mut backend = AppBackend::default();
    // No active session: syncing must not crash or open one.
    backend.sync_system_capture_settings();
    assert!(!backend.is_system_capturing());

    let base_time = chrono::Utc.with_ymd_and_hms(2026, 5, 6, 12, 0, 0).unwrap();
    backend
        .start_system_capture_session(
            16_000,
            base_time,
            "Google Chrome".into(),
            "youtube".into(),
            "youtube".into(),
        )
        .expect("start system capture session");

    // A settings change must propagate to the live controller, not tear down
    // the session (teardown is the runtime/stream-handle owner's job).
    backend.update_settings(SettingsPatch {
        threshold_dbfs: Some(-40.0),
        ..SettingsPatch::default()
    });
    assert!(backend.is_system_capturing());
}

#[test]
fn cloud_transcription_dispatch_snapshots_private_provider_credentials() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp.path().join("sample.wav");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    let mut backend = AppBackend::load_from_dir(tmp.path()).expect("backend");
    backend
        .save_openrouter_api_key(" sk-openrouter-test ")
        .expect("OpenRouter key");
    backend
        .save_openai_api_key(" sk-openai-test ")
        .expect("OpenAI key");
    backend
        .save_soniox_api_key(" soniox-test ")
        .expect("Soniox key");
    let endpoint = backend
        .save_custom_endpoint(
            EndpointKind::Transcription,
            "https://stt.example.com/v1",
            "whisper-1",
            " custom-test ",
        )
        .expect("custom endpoint");
    assert!(endpoint.api_key_configured);
    assert!(!format!("{endpoint:?}").contains("custom-test"));
    backend.update_settings(SettingsPatch {
        model_directory: Some(tmp.path().join("models").to_string_lossy().to_string()),
        selected_model: Some("openrouter-qwen3-asr-flash".into()),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, Some("openrouter-qwen3-asr-flash".into()));

    let started = backend
        .start_next_transcription_job()
        .expect("cloud job should start");
    let credentials = started.credentials.expect("credential snapshot");

    assert!(credentials.openrouter_configured());
    assert!(credentials.openai_configured());
    assert!(credentials.soniox_configured());
    assert!(!format!("{credentials:?}").contains("sk-openrouter-test"));
    assert!(!format!("{credentials:?}").contains("sk-openai-test"));
    assert!(!format!("{credentials:?}").contains("soniox-test"));
    assert!(format!("{credentials:?}").contains("custom_endpoint_configured: true"));
    assert!(!format!("{credentials:?}").contains("custom-test"));
}

#[test]
fn a_queued_recording_keeps_its_streaming_and_follows_the_fallback() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let model_directory = tmp.path().join("models");
    write_ready_local_models(&model_directory, &["whisper-medium", "whisper-small"]);
    let options = |streaming_enabled, fallback: Option<&str>| TranscriptionOptions {
        streaming_enabled,
        fallback_model_id: fallback.map(Into::into),
    };
    // Turned off, or changed, while the recording waits.
    for (index, chosen_since) in [None, Some("whisper-small")].into_iter().enumerate() {
        let audio_path = tmp.path().join(format!("sample-{index}.wav"));
        std::fs::write(&audio_path, b"wav bytes").expect("audio");
        let mut backend = AppBackend::default();
        backend.update_settings(SettingsPatch {
            model_directory: Some(model_directory.to_string_lossy().to_string()),
            selected_model: Some("openai-gpt-transcribe".into()),
            transcription_options: Some(options(true, Some("whisper-medium"))),
            ..SettingsPatch::default()
        });
        backend.enqueue_audio_file(&audio_path, None);

        backend.update_settings(SettingsPatch {
            transcription_options: Some(options(false, chosen_since)),
            ..SettingsPatch::default()
        });
        let started = backend
            .start_next_transcription_job()
            .expect("queued cloud job");

        assert_eq!(started.transcription_options, options(true, chosen_since));
    }
}

#[test]
fn switching_the_primary_model_keeps_the_saved_fallback_choice() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    let fallback = TranscriptionOptions {
        streaming_enabled: false,
        fallback_model_id: Some("soniox-async-v5".into()),
    };
    backend.update_settings(SettingsPatch {
        model_directory: Some(tmp.path().to_string_lossy().to_string()),
        selected_model: Some("openai-gpt-transcribe".into()),
        transcription_options: Some(fallback.clone()),
        ..SettingsPatch::default()
    });

    // Soniox cannot back itself up, but the choice must survive the round trip.
    for model in ["soniox-realtime-v5", "openai-gpt-transcribe"] {
        backend.update_settings(SettingsPatch {
            selected_model: Some(model.into()),
            ..SettingsPatch::default()
        });
    }

    let saved = backend.settings().transcription_options;
    assert_eq!(saved.fallback_model_id, fallback.fallback_model_id);
}

fn same_studio_microphones() -> Vec<CaptureMicrophoneEntry> {
    vec![
        CaptureMicrophoneEntry {
            id: "input-studio".to_string(),
            label: "Studio".to_string(),
            core_audio_uid: Some("uid-studio".to_string()),
        },
        CaptureMicrophoneEntry {
            id: "input-studio".to_string(),
            label: "Studio".to_string(),
            core_audio_uid: Some("uid-studio".to_string()),
        },
    ]
}

fn parity_settings_patch(
    save_root: &std::path::Path,
    microphones: Vec<CaptureMicrophoneEntry>,
    merge: bool,
    priority: bool,
) -> SettingsPatch {
    SettingsPatch {
        save_root: Some(save_root.to_string_lossy().to_string()),
        audio_format: Some(AudioFormat::Wav),
        capture_microphones: Some(microphones),
        merge_microphone_inputs: Some(merge),
        priority_microphone_inputs: Some(priority),
        threshold_dbfs: Some(-45.0),
        attack_ms: Some(100),
        release_ms: Some(250),
        pre_roll_ms: Some(0),
        lead_in_padding_ms: Some(0),
        post_roll_ms: Some(0),
        min_chunk_ms: Some(100),
        transcription_enabled: Some(true),
        ..SettingsPatch::default()
    }
}

fn feed_constant_frames(
    backend: &mut AppBackend,
    slots: &[MicrophoneSlot],
    sample: f32,
    speech_frames: i64,
    silence_frames: i64,
) {
    let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
    let mut step = 1;
    for _ in 0..speech_frames {
        let captured_at = base_time + chrono::Duration::milliseconds(step * 100);
        for slot in slots {
            backend
                .process_audio_frame_for_slot(
                    *slot,
                    AudioFrame {
                        samples: vec![sample],
                        duration_ms: 100,
                        captured_at,
                    },
                )
                .expect("speech frame");
        }
        step += 1;
    }
    for _ in 0..silence_frames {
        let captured_at = base_time + chrono::Duration::milliseconds(step * 100);
        for slot in slots {
            backend
                .process_audio_frame_for_slot(
                    *slot,
                    AudioFrame {
                        samples: vec![0.0],
                        duration_ms: 100,
                        captured_at,
                    },
                )
                .expect("silence frame");
        }
        step += 1;
    }
}

fn wav_pcm16_samples(path: &std::path::Path) -> Vec<i16> {
    let bytes = std::fs::read(path).expect("wav bytes");
    let data_at = bytes
        .windows(4)
        .position(|marker| marker == b"data")
        .expect("wav data chunk");
    let size =
        u32::from_le_bytes(bytes[data_at + 4..data_at + 8].try_into().expect("size")) as usize;
    let start = data_at + 8;
    bytes[start..start + size]
        .chunks_exact(2)
        .map(|sample| i16::from_le_bytes([sample[0], sample[1]]))
        .collect()
}

fn speech_peak(samples: &[i16]) -> i16 {
    samples
        .iter()
        .filter(|sample| sample.abs() > 1_000)
        .map(|sample| sample.abs())
        .max()
        .unwrap_or(0)
}

#[test]
fn same_device_separated_audio_matches_primary_only_transcription_input() {
    let speech = 0.4;
    let primary_only = {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mut backend = AppBackend::default();
        backend.update_settings(parity_settings_patch(
            tmp.path(),
            vec![CaptureMicrophoneEntry {
                id: "input-studio".to_string(),
                label: "Studio".to_string(),
                core_audio_uid: Some("uid-studio".to_string()),
            }],
            false,
            false,
        ));
        let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
        backend
            .start_capture_session_for_slot(
                MicrophoneSlot::Primary,
                10,
                base_time,
                "input-studio",
                "Studio",
                false,
            )
            .expect("start primary only");
        feed_constant_frames(&mut backend, &[MicrophoneSlot::Primary], speech, 5, 8);
        let snapshot = backend.queue_snapshot();
        assert_eq!(snapshot.jobs.len(), 1);
        wav_pcm16_samples(&snapshot.jobs[0].audio_path)
    };
    assert!(speech_peak(&primary_only) > 8_000);

    let tmp = tempfile::tempdir().expect("tempdir");
    let mut backend = AppBackend::default();
    backend.update_settings(parity_settings_patch(
        tmp.path(),
        same_studio_microphones(),
        false,
        false,
    ));
    assert_eq!(backend.settings().capture_microphones.len(), 2);
    assert_eq!(
        backend.settings().capture_microphones[0].id,
        backend.settings().capture_microphones[1].id
    );
    let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
    for slot in [MicrophoneSlot::Primary, MicrophoneSlot::Secondary] {
        backend
            .start_capture_session_for_slot(slot, 10, base_time, "input-studio", "Studio", false)
            .expect("start shared-device slot");
    }
    feed_constant_frames(
        &mut backend,
        &[MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
        speech,
        5,
        8,
    );

    let snapshot = backend.queue_snapshot();
    assert_eq!(snapshot.pending_count, 2);
    let mut jobs = snapshot.jobs.clone();
    jobs.sort_by(|left, right| left.audio_path.cmp(&right.audio_path));
    let paths = jobs
        .iter()
        .map(|job| job.audio_path.to_string_lossy().to_string())
        .collect::<Vec<_>>();
    assert!(paths.iter().any(|path| path.contains("mic-primary")));
    assert!(paths.iter().any(|path| path.contains("mic-secondary")));
    for job in &jobs {
        let samples = wav_pcm16_samples(&job.audio_path);
        assert_eq!(
            samples, primary_only,
            "slot audio drifted from Primary-only"
        );
        let metadata: ChunkMetadata = serde_json::from_slice(
            &std::fs::read(job.audio_path.with_extension("json")).expect("metadata"),
        )
        .expect("parse metadata");
        assert_eq!(metadata.device_id, "input-studio");
        assert!(metadata.microphone_slot.is_some());
    }
    let started_keys = backend
        .drain_live_events()
        .into_iter()
        .filter_map(|event| match event {
            LiveTranscriptEvent::Started { source_key, .. } => Some(source_key),
            _ => None,
        })
        .collect::<Vec<_>>();
    assert!(
        started_keys
            .iter()
            .any(|key| key == "microphone:primary:input-studio")
    );
    assert!(
        started_keys
            .iter()
            .any(|key| key == "microphone:secondary:input-studio")
    );
}

fn assert_duplicate_mix_keeps_primary_level(label: &str, samples: &[i16]) {
    let peak = speech_peak(samples);
    assert!(
        peak > 8_000 && peak < 20_000,
        "{label} duplicate mix cancelled or summed the primary signal (peak {peak})"
    );
}

#[test]
fn same_device_merge_and_priority_audio_keep_one_primary_quality_signal() {
    for (merge, priority, label) in [(true, false, "mic-merged"), (false, true, "mic-priority")] {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mut backend = AppBackend::default();
        backend.update_settings(parity_settings_patch(
            tmp.path(),
            same_studio_microphones(),
            merge,
            priority,
        ));
        let base_time = chrono::DateTime::<chrono::Utc>::UNIX_EPOCH;
        for slot in [MicrophoneSlot::Primary, MicrophoneSlot::Secondary] {
            backend
                .start_capture_session_for_slot(
                    slot,
                    10,
                    base_time,
                    "input-studio",
                    "Studio",
                    false,
                )
                .expect(label);
        }
        feed_constant_frames(
            &mut backend,
            &[MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
            0.4,
            8,
            8,
        );
        let snapshot = backend.queue_snapshot();
        assert_eq!(snapshot.jobs.len(), 1, "{label}");
        assert!(
            snapshot.jobs[0]
                .audio_path
                .to_string_lossy()
                .contains(label),
            "{label}"
        );
        let samples = wav_pcm16_samples(&snapshot.jobs[0].audio_path);
        assert_duplicate_mix_keeps_primary_level(label, &samples);
        let summed = (0.8 * i16::MAX as f32) as i16;
        assert!(
            samples.iter().all(|sample| sample.abs() < summed - 1_000),
            "{label} summed both copies of the same microphone"
        );
    }
}

fn write_microphone_chunk(save_root: &std::path::Path, stem: &str) -> PathBuf {
    let audio_path = save_root.join("20260611").join(format!("{stem}.wav"));
    std::fs::create_dir_all(audio_path.parent().expect("audio parent")).expect("audio dir");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    let now = chrono::Utc::now();
    let metadata = ChunkMetadata {
        model_id: "whisper-medium".into(),
        requested_model_id: None,
        effective_model_id: None,
        fallback_from_model_id: None,
        device_id: "input-0-mic".into(),
        device_name: "Mic".into(),
        sample_rate: 16_000,
        threshold_dbfs: -42.0,
        attack_ms: 100,
        release_ms: 1_000,
        pre_roll_ms: 1_000,
        lead_in_padding_ms: 300,
        post_roll_ms: 300,
        min_chunk_ms: 600,
        max_chunk_ms: 120_000,
        started_at: now,
        ended_at: now,
        duration_ms: 1000,
        transcription_status: TranscriptionStatus::Queued,
        transcribed_at: None,
        transcript_text: None,
        original_transcript_text: None,
        typed: None,
        app_version: "0.0.0".into(),
        used_fallback_device: false,
        live_capture_chunk_id: None,
        source: ChunkSource::Microphone,
        source_label: None,
        microphone_slot: None,
        microphone_inputs: Vec::new(),
    };
    std::fs::write(
        audio_path.with_extension("json"),
        serde_json::to_vec_pretty(&metadata).expect("metadata json"),
    )
    .expect("metadata");
    audio_path
}

fn backend_for_audio_retention(save_root: &std::path::Path, discard: bool) -> AppBackend {
    let model_dir = save_root.join("models");
    write_ready_local_model(&model_dir, "whisper-medium");
    let mut backend = AppBackend::default();
    backend.update_settings(SettingsPatch {
        model_directory: Some(model_dir.to_string_lossy().to_string()),
        selected_model: Some("whisper-medium".into()),
        discard_transcript_audio: Some(discard),
        ..wav_settings_patch(save_root)
    });
    backend
}

struct FailingTranscriber;

impl Transcriber for FailingTranscriber {
    fn transcribe(&self, _request: TranscriptionRequest<'_>) -> Result<String, TranscriptionError> {
        Err(TranscriptionError::Engine("decoder crashed".into()))
    }
}

#[test]
fn discarded_recording_audio_keeps_the_transcript_and_blocks_reruns() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = write_microphone_chunk(tmp.path(), "260611-024304");
    let mut backend = backend_for_audio_retention(tmp.path(), true);
    backend.enqueue_audio_file(&audio_path, Some("whisper-medium".to_string()));

    let snapshot = backend
        .process_next_transcription_with(StaticTranscriber::default())
        .expect("process transcription");

    let job = snapshot.jobs.last().expect("job").clone();
    assert_eq!(job.status, QueueJobStatus::Completed);
    assert!(job.audio_discarded);
    assert!(!audio_path.exists());
    assert_eq!(
        std::fs::read_to_string(audio_path.with_extension("txt")).expect("transcript"),
        "queued transcript\n"
    );
    assert!(audio_path.with_extension("json").exists());
    let retry_error = backend.retry_job(job.id).expect_err("retry without audio");
    assert!(retry_error.contains("no longer available"), "{retry_error}");
    assert_eq!(
        std::fs::read_to_string(audio_path.with_extension("txt")).expect("transcript kept"),
        "queued transcript\n"
    );

    let mut trashed = Vec::new();
    let result = backend
        .trash_activity_jobs_with(vec![job.id], |path| {
            trashed.push(path.to_path_buf());
            Ok(())
        })
        .expect("trash activity");
    assert_eq!(result.trashed_ids, vec![job.id]);
    assert_eq!(trashed, vec![audio_path]);
}

#[test]
fn audio_is_kept_by_default_for_imports_and_for_failed_jobs() {
    let tmp = tempfile::tempdir().expect("tempdir");

    let kept_by_default = write_microphone_chunk(tmp.path(), "260611-024305");
    let mut backend = backend_for_audio_retention(tmp.path(), false);
    backend.enqueue_audio_file(&kept_by_default, Some("whisper-medium".to_string()));
    let snapshot = backend
        .process_next_transcription_with(StaticTranscriber::default())
        .expect("process default");
    assert!(!snapshot.jobs.last().expect("job").audio_discarded);
    assert!(kept_by_default.exists());

    let archive = tmp.path().join("archive");
    let imported = tmp.path().join("picked").join("interview.wav");
    std::fs::create_dir_all(imported.parent().expect("picked dir")).expect("picked dir");
    std::fs::write(&imported, b"wav bytes").expect("imported audio");
    let failed = write_microphone_chunk(&archive, "260611-024306");
    let mut backend = backend_for_audio_retention(&archive, true);
    backend.enqueue_audio_file(&imported, Some("whisper-medium".to_string()));
    backend
        .process_next_transcription_with(StaticTranscriber::default())
        .expect("process import");
    assert!(
        imported.exists(),
        "imported audio outside WakeNote recordings is never deleted"
    );
    assert!(imported.with_extension("txt").exists());

    backend.enqueue_audio_file(&failed, Some("whisper-medium".to_string()));
    let snapshot = backend
        .process_next_transcription_with(FailingTranscriber)
        .expect("process failure");
    let job = snapshot
        .jobs
        .iter()
        .find(|job| job.audio_path == failed)
        .expect("failed job");
    assert_eq!(job.status, QueueJobStatus::Failed);
    assert!(!job.audio_discarded);
    assert!(failed.exists(), "failed jobs keep audio for retries");
}

#[test]
fn reprocessing_keeps_audio_and_trashing_a_discarded_transcript_clears_its_activity_row() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let reprocessed = write_microphone_chunk(tmp.path(), "260611-024307");
    let mut backend = backend_for_audio_retention(tmp.path(), false);
    backend.enqueue_audio_file(&reprocessed, Some("whisper-medium".to_string()));
    backend
        .process_next_transcription_with(StaticTranscriber::default())
        .expect("first run");
    backend.update_settings(SettingsPatch {
        discard_transcript_audio: Some(true),
        ..SettingsPatch::default()
    });
    backend
        .regenerate_transcript(&reprocessed, None)
        .expect("regenerate");
    let snapshot = backend
        .process_next_transcription_with(StaticTranscriber::default())
        .expect("reprocess");
    let job = snapshot
        .jobs
        .iter()
        .find(|job| job.audio_path == reprocessed)
        .expect("reprocessed job");
    assert_eq!(job.status, QueueJobStatus::Completed);
    assert!(!job.audio_discarded);
    assert!(
        reprocessed.exists(),
        "explicit reprocessing keeps the audio"
    );

    let discarded = write_microphone_chunk(tmp.path(), "260611-024308");
    backend.enqueue_audio_file(&discarded, Some("whisper-medium".to_string()));
    let snapshot = backend
        .process_next_transcription_with(StaticTranscriber::default())
        .expect("discarding run");
    assert!(
        snapshot
            .jobs
            .iter()
            .any(|job| job.audio_path == discarded && job.audio_discarded)
    );
    let fake_trash = tmp.path().join("fake-trash");
    std::fs::create_dir_all(&fake_trash).expect("fake trash");
    let outcome = backend
        .trash_transcripts_with(vec![discarded.with_extension("txt")], |reference| {
            wakenote::trash::move_recording_bundle_to_trash_with(reference, |stage_path| {
                let destination = fake_trash.join(stage_path.file_name().expect("stage name"));
                std::fs::rename(stage_path, &destination).map_err(|error| error.to_string())?;
                Ok(destination)
            })
        })
        .expect("trash transcript");

    assert_eq!(outcome.trashed_transcript_paths.len(), 1);
    assert!(
        !backend
            .queue_snapshot()
            .jobs
            .iter()
            .any(|job| job.audio_path == discarded),
        "the Activity row of a trashed transcript is removed even without audio"
    );
}
