use wakenote::cloud_transcription::EndpointKind;
use wakenote::commands::AppBackend;
use wakenote::persistence::{
    AppPersistence, ListVisibilityKind, ListVisibilityTarget, PersistenceError,
    SetListVisibilityRequest,
};
use wakenote::queue::{QueueIssueCode, QueueIssueSeverity, QueueJobStatus, TranscriptionQueue};
use wakenote::settings::{
    AppSettings, DictionaryEntry, FloatingOverlayPosition, OverlayBackgroundStyle, SettingsPatch,
    SubtitleAnimation, ThemeMode,
};

#[test]
fn persistence_round_trips_settings_json() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());
    let mut settings = AppSettings::default();
    settings.apply_patch(SettingsPatch {
        recording_enabled: Some(false),
        threshold_dbfs: Some(-38.0),
        selected_microphone: Some("input-1-usb-mic".to_string()),
        selected_microphone_label: Some("USB Mic".to_string()),
        save_root: Some("/tmp/wakenote-recordings".to_string()),
        theme_mode: Some(ThemeMode::Light),
        dictionary_enabled: Some(true),
        dictionary: Some(vec![DictionaryEntry {
            id: "wake".to_string(),
            term: " WakeNote ".to_string(),
            aliases: vec![" wake note ".to_string()],
            enabled: true,
        }]),
        permission_onboarding_seen: Some(true),
        floating_overlay_position: Some(FloatingOverlayPosition::BottomRight),
        subtitle_duration_seconds: Some(9),
        subtitle_animation: Some(SubtitleAnimation::Dissolve),
        ..SettingsPatch::default()
    });

    store.save_settings(&settings).expect("save settings");

    let loaded = store
        .load_settings()
        .expect("load settings")
        .expect("settings");
    assert!(!loaded.recording_enabled);
    assert_eq!(loaded.threshold_dbfs, -38.0);
    assert_eq!(loaded.selected_microphone, "input-1-usb-mic");
    assert_eq!(loaded.selected_microphone_label, "USB Mic");
    assert_eq!(loaded.save_root, "/tmp/wakenote-recordings");
    assert_eq!(loaded.theme_mode, ThemeMode::Light);
    assert_eq!(loaded.dictionary[0].term, "WakeNote");
    assert_eq!(loaded.dictionary[0].aliases, vec!["wake note"]);
    assert!(loaded.save_root_confirmed);
    assert!(loaded.permission_onboarding_seen);
    assert_eq!(
        loaded.floating_overlay_position,
        FloatingOverlayPosition::BottomRight
    );
    assert_eq!(loaded.subtitle_duration_seconds, 9);
    assert_eq!(loaded.subtitle_animation, SubtitleAnimation::Dissolve);
}

#[test]
fn persistence_round_trips_each_provider_api_key_in_its_own_file() {
    struct ProviderApiKey {
        secrets_file: &'static str,
        padded_key: &'static str,
        trimmed_key: &'static str,
        save: fn(&AppPersistence, &str) -> Result<(), PersistenceError>,
        load: fn(&AppPersistence) -> Result<Option<String>, PersistenceError>,
        delete: fn(&AppPersistence) -> Result<(), PersistenceError>,
        configured: fn(&AppPersistence) -> Result<bool, PersistenceError>,
    }

    let providers = [
        ProviderApiKey {
            secrets_file: "openrouter-secrets.json",
            padded_key: "  sk-or-test-key  ",
            trimmed_key: "sk-or-test-key",
            save: AppPersistence::save_openrouter_api_key,
            load: AppPersistence::load_openrouter_api_key,
            delete: AppPersistence::delete_openrouter_api_key,
            configured: AppPersistence::openrouter_api_key_configured,
        },
        ProviderApiKey {
            secrets_file: "openai-secrets.json",
            padded_key: "  sk-openai-test-key  ",
            trimmed_key: "sk-openai-test-key",
            save: AppPersistence::save_openai_api_key,
            load: AppPersistence::load_openai_api_key,
            delete: AppPersistence::delete_openai_api_key,
            configured: AppPersistence::openai_api_key_configured,
        },
        ProviderApiKey {
            secrets_file: "soniox-secrets.json",
            padded_key: "  soniox-test-key  ",
            trimmed_key: "soniox-test-key",
            save: AppPersistence::save_soniox_api_key,
            load: AppPersistence::load_soniox_api_key,
            delete: AppPersistence::delete_soniox_api_key,
            configured: AppPersistence::soniox_api_key_configured,
        },
    ];
    let secrets_files = providers.each_ref().map(|provider| provider.secrets_file);

    for provider in &providers {
        let label = provider.secrets_file;
        let tmp = tempfile::tempdir().expect("tempdir");
        let store = AppPersistence::new(tmp.path());

        assert!(!(provider.configured)(&store).expect(label), "{label}");
        assert!((provider.save)(&store, "  ").is_err(), "{label}");
        assert!(!(provider.configured)(&store).expect(label), "{label}");

        (provider.save)(&store, provider.padded_key).expect(label);
        assert!((provider.configured)(&store).expect(label), "{label}");
        assert_eq!(
            (provider.load)(&store).expect(label),
            Some(provider.trimmed_key.to_string()),
            "{label}"
        );
        assert!(tmp.path().join(provider.secrets_file).exists(), "{label}");
        assert!(!tmp.path().join("settings.json").exists(), "{label}");
        for other_file in secrets_files
            .iter()
            .filter(|file| **file != provider.secrets_file)
        {
            assert!(
                !tmp.path().join(other_file).exists(),
                "{label} wrote {other_file}"
            );
        }

        (provider.delete)(&store).expect(label);
        (provider.delete)(&store).expect(label);
        assert!(!(provider.configured)(&store).expect(label), "{label}");
        assert_eq!((provider.load)(&store).expect(label), None, "{label}");
    }
}

#[test]
fn the_built_in_model_replaces_only_a_default_that_was_never_installed() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());
    let models = tmp.path().join("models");
    std::fs::create_dir_all(&models).expect("model directory");
    let load = |selected: &str, meeting: &str, options: serde_json::Value| {
        std::fs::write(
            tmp.path().join("settings.json"),
            serde_json::json!({
                "model_directory": models,
                "selected_model": selected,
                "meeting_model": meeting,
                "dictation_model": "whisper-medium",
                "transcription_options": options,
            })
            .to_string(),
        )
        .expect("settings");
        let settings = store.load_settings().expect("load").expect("settings");
        assert_eq!(settings.dictation_model, "whisper-medium");
        [settings.selected_model, settings.meeting_model]
    };
    let older = serde_json::json!({
        "streaming_enabled": false,
        "cost_limit_fallback_enabled": false,
        "cost_limit_fallback_model_id": null,
    });
    let current = serde_json::json!({ "fallback_model_id": null });

    assert_eq!(
        load("whisper-medium", "whisper-medium", older.clone()),
        ["tiny-asr", ""]
    );
    assert_eq!(
        load("custom-endpoint", "whisper-medium", older.clone()),
        ["custom-endpoint", ""]
    );
    assert_eq!(
        load("whisper-large", "soniox-async-v5", older.clone()),
        ["whisper-large", "soniox-async-v5"]
    );
    // From here on, a missing model is one the user picked.
    assert_eq!(
        load("whisper-medium", "whisper-medium", current),
        ["whisper-medium", "whisper-medium"]
    );

    std::fs::write(models.join("whisper-medium.bin"), b"installed").expect("model");
    assert_eq!(
        load("whisper-medium", "whisper-medium", older.clone()),
        ["whisper-medium", "whisper-medium"]
    );

    // The chosen folder is on a disk that is not connected.
    std::fs::remove_dir_all(&models).expect("disconnect");
    assert_eq!(
        load("whisper-medium", "whisper-medium", older),
        ["whisper-medium", "whisper-medium"]
    );
}

#[test]
fn persistence_migrates_legacy_settings_with_missing_fields() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());
    std::fs::write(
        tmp.path().join("settings.json"),
        r##"{
          "recording_enabled": false,
          "threshold_dbfs": -39.5,
          "save_root": "/tmp/legacy-wakenote",
          "floating_overlay_background_color": "#123456",
          "floating_overlay_background_opacity": 68,
          "dictation_bubble_background_color": "#ffffff",
          "dictation_bubble_background_opacity": 41
        }"##,
    )
    .expect("legacy settings");

    let loaded = store
        .load_settings()
        .expect("load settings")
        .expect("settings");

    assert!(!loaded.recording_enabled);
    assert_eq!(loaded.threshold_dbfs, -39.5);
    assert_eq!(loaded.save_root, "/tmp/legacy-wakenote");
    assert!(loaded.save_root_confirmed);
    assert!(loaded.transcription_enabled);
    assert!(!loaded.calibration_completed);
    assert_eq!(loaded.attack_ms, 200);
    assert_eq!(loaded.release_ms, 1_000);
    assert_eq!(loaded.pre_roll_ms, 400);
    assert_eq!(loaded.lead_in_padding_ms, 200);
    assert_eq!(loaded.post_roll_ms, 400);
    assert_eq!(loaded.min_chunk_ms, 800);
    assert_eq!(loaded.max_chunk_ms, 180_000);
    assert_eq!(loaded.selected_model, "tiny-asr");
    assert!(loaded.start_live_input_on_launch);
    assert!(loaded.permission_onboarding_seen);
    assert!(loaded.suppress_low_confidence_transcripts);
    assert_eq!(loaded.theme_mode, ThemeMode::Dark);
    assert_eq!(loaded.theme_primary_color, "#000");
    assert_eq!(loaded.floating_overlay_background_color, "#000000");
    assert_eq!(loaded.floating_overlay_background_opacity, 68);
    assert_eq!(
        loaded.subtitle_background_style,
        OverlayBackgroundStyle::Translucent
    );
    assert_eq!(loaded.subtitle_text_outline_width_px, 0);
    assert_eq!(loaded.subtitle_text_outline_color, "#000000");
    assert_eq!(loaded.dictation_bubble_text_outline_width_px, 0);
    assert_eq!(loaded.dictation_bubble_text_outline_color, "#ffffff");
    assert_eq!(loaded.dictation_bubble_background_color, "#ffffff");
    assert_eq!(loaded.dictation_bubble_background_opacity, 41);
    assert_eq!(
        loaded.floating_overlay_position,
        FloatingOverlayPosition::Top
    );
    assert_eq!(loaded.openrouter_model, "deepseek/deepseek-v4.1-flash-1214");
    assert_eq!(loaded.llm_max_iterations, 3);
    assert!(loaded.dictionary_enabled);
    assert!(loaded.dictionary.is_empty());
    assert!(
        loaded
            .llm_summary_prompt_template
            .contains("{{transcripts}}")
    );
    assert!(loaded.llm_report_prompt_template.contains("# Action Items"));
}

#[test]
fn persistence_round_trips_queue_and_recovers_running_jobs_as_pending() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());
    let mut queue = TranscriptionQueue::new();
    let first = queue.enqueue_file("/recordings/20260506/230709.wav", "whisper-medium");
    let second = queue.enqueue_file("/recordings/20260506/230810.wav", "whisper-small");
    queue.start_next().expect("running job");
    queue
        .mark_failed(second, "checksum mismatch")
        .expect("fail job");

    store.save_queue(&queue).expect("save queue");

    let loaded = store.load_queue().expect("load queue").expect("queue");
    assert_eq!(loaded.job(first).unwrap().status, QueueJobStatus::Pending);
    assert_eq!(loaded.job(second).unwrap().status, QueueJobStatus::Failed);

    let third = {
        let mut loaded = loaded;
        loaded.enqueue_file("/recordings/20260506/230911.wav", "whisper-medium")
    };
    assert_eq!(third, 3);
}

#[test]
fn persistence_removes_legacy_non_actionable_activity_outcomes() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());
    std::fs::write(
        tmp.path().join("transcription-queue.json"),
        r#"{
          "jobs": [
            {"id": 1, "audio_path": "/recordings/empty.wav", "model_id": "openai-gpt-transcribe", "status": "failed", "error": "OpenAI returned an empty transcript", "is_read": false},
            {"id": 2, "audio_path": "/recordings/silent.wav", "model_id": "whisper-medium", "status": "failed", "error": "No speech detected", "is_read": true},
            {"id": 3, "audio_path": "/recordings/broken.wav", "model_id": "whisper-medium", "status": "failed", "error": "model missing", "is_read": false}
          ],
          "next_id": 3
        }"#,
    )
    .expect("legacy queue");

    let queue = store.load_queue().expect("load queue").expect("queue");
    assert_eq!(queue.job(1), None);
    assert_eq!(queue.job(2), None);

    let broken = queue.job(3).expect("broken job");
    assert_eq!(
        broken
            .issue
            .as_ref()
            .map(|issue| (issue.severity, issue.code)),
        Some((QueueIssueSeverity::Error, QueueIssueCode::Unknown)),
    );
    assert_eq!(broken.issue.as_ref().expect("issue").occurred_at, None);

    let persisted = std::fs::read_to_string(tmp.path().join("transcription-queue.json"))
        .expect("compacted queue");
    assert!(!persisted.contains("OpenAI returned an empty transcript"));
    assert!(!persisted.contains("No speech detected"));
}

#[test]
fn persistence_does_not_save_non_actionable_activity_outcomes() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());
    let mut queue = TranscriptionQueue::new();
    let silent = queue.enqueue_file("/recordings/silent.wav", "whisper-medium");
    let failed = queue.enqueue_file("/recordings/failed.wav", "whisper-medium");
    queue
        .mark_failed_with_issue(
            silent,
            wakenote::queue::QueueJobIssue::warning(QueueIssueCode::NoSpeech, "No speech detected"),
        )
        .expect("no speech outcome");
    queue
        .mark_failed(failed, "model missing")
        .expect("actionable failure");

    store.save_queue(&queue).expect("save queue");

    let loaded = store.load_queue().expect("load queue").expect("queue");
    assert_eq!(loaded.job(silent), None);
    assert_eq!(
        loaded.job(failed).expect("actionable job").status,
        QueueJobStatus::Failed,
    );
}

#[test]
fn persistence_drops_low_confidence_warnings_after_three_days() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());
    let mut queue = TranscriptionQueue::new();
    let expired = queue.enqueue_file("/recordings/expired-artifact.wav", "custom-endpoint");
    let recent = queue.enqueue_file("/recordings/recent-artifact.wav", "custom-endpoint");
    let failed = queue.enqueue_file("/recordings/failed.wav", "custom-endpoint");
    let clean = queue.enqueue_file("/recordings/clean.wav", "custom-endpoint");

    let mut expired_issue = wakenote::queue::QueueJobIssue::warning(
        QueueIssueCode::TranscriptArtifact,
        "Low-confidence transcript: repeated-token-run",
    );
    expired_issue.occurred_at = Some(
        (chrono::Utc::now() - chrono::Duration::days(3) - chrono::Duration::seconds(1))
            .to_rfc3339(),
    );
    queue
        .mark_completed_with_issue(expired, expired_issue)
        .expect("expired warning");

    let mut recent_issue = wakenote::queue::QueueJobIssue::warning(
        QueueIssueCode::LowConfidence,
        "Low-confidence transcript",
    );
    recent_issue.occurred_at = Some(
        (chrono::Utc::now() - chrono::Duration::days(3) + chrono::Duration::hours(1)).to_rfc3339(),
    );
    queue
        .mark_completed_with_issue(recent, recent_issue)
        .expect("recent warning");
    queue
        .mark_failed(failed, "model missing")
        .expect("actionable failure");
    queue.mark_completed(clean).expect("clean completion");

    store.save_queue(&queue).expect("save queue");
    let loaded = store.load_queue().expect("load queue").expect("queue");

    assert_eq!(loaded.job(expired), None);
    assert_eq!(
        loaded.job(recent).expect("recent warning").status,
        QueueJobStatus::Completed,
    );
    assert_eq!(
        loaded.job(failed).expect("failed job").status,
        QueueJobStatus::Failed,
    );
    assert_eq!(
        loaded.job(clean).expect("clean job").status,
        QueueJobStatus::Completed,
    );
}

#[test]
fn backend_persists_marking_all_activity_outcomes_read() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());
    let mut queue = TranscriptionQueue::new();
    let failed = queue.enqueue_file("/recordings/failed.wav", "whisper-medium");
    let cancelled = queue.enqueue_file("/recordings/cancelled.wav", "whisper-medium");
    let skipped = queue.enqueue_file("/recordings/skipped.wav", "whisper-medium");
    queue
        .mark_failed(failed, "model missing")
        .expect("fail job");
    assert_eq!(queue.start_next().expect("start job").id, cancelled);
    queue
        .cancel_current("cancelled by user")
        .expect("cancel job");
    queue.skip(skipped).expect("skip job");
    store.save_queue(&queue).expect("save unread outcomes");

    let mut backend = AppBackend::load_from_dir(tmp.path()).expect("load backend");
    let marked = backend.mark_all_activity_read();
    assert!(marked.jobs.iter().all(|job| job.is_read));
    drop(backend);

    let reloaded = AppBackend::load_from_dir(tmp.path()).expect("reload backend");
    assert!(reloaded.queue_snapshot().jobs.iter().all(|job| job.is_read));
}

#[test]
fn persistence_compacts_completed_queue_history_on_load() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());
    let mut queue = TranscriptionQueue::new();
    let mut ids = Vec::new();
    for index in 0..102 {
        let id = queue.enqueue_file(
            format!("/recordings/20260506/{index:06}.wav"),
            "whisper-medium",
        );
        queue.mark_completed(id).expect("complete job");
        ids.push(id);
    }
    let pending = queue.enqueue_file("/recordings/20260506/pending.wav", "whisper-medium");
    std::fs::write(
        tmp.path().join("transcription-queue.json"),
        serde_json::to_vec_pretty(&queue).expect("queue json"),
    )
    .expect("raw queue json");

    let loaded = store.load_queue().expect("load queue").expect("queue");

    assert_eq!(loaded.job(ids[0]), None);
    assert_eq!(loaded.job(ids[1]), None);
    assert_eq!(
        loaded.job(ids[2]).unwrap().status,
        QueueJobStatus::Completed
    );
    assert_eq!(
        loaded.job(*ids.last().unwrap()).unwrap().status,
        QueueJobStatus::Completed
    );
    assert_eq!(loaded.job(pending).unwrap().status, QueueJobStatus::Pending);
    assert_eq!(loaded.snapshot().jobs.len(), 101);
}

#[test]
fn backend_loaded_from_dir_persists_settings_and_queue_mutations() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let audio_path = tmp
        .path()
        .join("recordings")
        .join("20260506")
        .join("230709.wav");
    std::fs::create_dir_all(audio_path.parent().unwrap()).expect("audio dir");
    std::fs::write(&audio_path, b"wav bytes").expect("audio");
    let mut backend = AppBackend::load_from_dir(tmp.path()).expect("load backend");

    backend.update_settings(SettingsPatch {
        transcription_enabled: Some(false),
        threshold_dbfs: Some(-42.0),
        ..SettingsPatch::default()
    });
    backend.enqueue_audio_file(&audio_path, None);

    let reloaded = AppBackend::load_from_dir(tmp.path()).expect("reload backend");
    assert!(!reloaded.settings().transcription_enabled);
    assert_eq!(reloaded.settings().threshold_dbfs, -42.0);
    assert_eq!(reloaded.queue_snapshot().pending_count, 1);
}

#[test]
fn backend_list_visibility_follows_the_current_save_root() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let app_data = tmp.path().join("app-data");
    let first_root = tmp.path().join("first-save-root");
    let second_root = tmp.path().join("second-save-root");
    let mut backend = AppBackend::load_from_dir(&app_data).expect("load backend");
    backend.update_settings(SettingsPatch {
        save_root: Some(first_root.to_string_lossy().into_owned()),
        ..SettingsPatch::default()
    });

    backend
        .set_list_visibility(SetListVisibilityRequest {
            targets: vec![ListVisibilityTarget {
                kind: ListVisibilityKind::Meeting,
                id: "meeting-1".to_string(),
            }],
            hidden: true,
        })
        .expect("hide meeting");
    assert!(
        backend
            .load_list_visibility()
            .expect("first root visibility")
            .meetings
            .contains("meeting-1")
    );

    backend.update_settings(SettingsPatch {
        save_root: Some(second_root.to_string_lossy().into_owned()),
        ..SettingsPatch::default()
    });
    assert!(
        backend
            .load_list_visibility()
            .expect("second root visibility")
            .meetings
            .is_empty()
    );
}

fn visibility_target(kind: ListVisibilityKind, id: &str) -> ListVisibilityTarget {
    ListVisibilityTarget {
        kind,
        id: id.to_string(),
    }
}

#[test]
fn list_visibility_is_scoped_by_save_root_and_restorable() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path().join("app-data"));
    let first_root = tmp.path().join("first-save-root");
    let second_root = tmp.path().join("second-save-root");
    let meeting = visibility_target(ListVisibilityKind::Meeting, "meeting-1");

    store
        .set_list_visibility(
            &first_root,
            &SetListVisibilityRequest {
                targets: vec![meeting.clone()],
                hidden: true,
            },
        )
        .expect("hide meeting");

    assert!(
        store
            .load_list_visibility(&first_root)
            .expect("first root visibility")
            .meetings
            .contains("meeting-1")
    );
    assert!(
        store
            .load_list_visibility(&second_root)
            .expect("second root visibility")
            .meetings
            .is_empty()
    );

    store
        .set_list_visibility(
            &first_root,
            &SetListVisibilityRequest {
                targets: vec![meeting],
                hidden: false,
            },
        )
        .expect("restore meeting");

    assert!(
        store
            .load_list_visibility(&first_root)
            .expect("restored visibility")
            .meetings
            .is_empty()
    );
}

#[test]
fn list_visibility_commits_mixed_targets_together_and_deduplicates() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path().join("app-data"));
    let save_root = tmp.path().join("save-root");
    let meeting = visibility_target(ListVisibilityKind::Meeting, "meeting-1");
    let request = SetListVisibilityRequest {
        targets: vec![
            meeting.clone(),
            meeting,
            visibility_target(
                ListVisibilityKind::Transcript,
                "/save/2026-07-18/transcript.txt",
            ),
            visibility_target(ListVisibilityKind::ReportRun, "run-1"),
            visibility_target(ListVisibilityKind::LegacyReport, "report-1"),
        ],
        hidden: true,
    };

    let hidden = store
        .set_list_visibility(&save_root, &request)
        .expect("hide mixed targets");

    assert_eq!(hidden.meetings.len(), 1);
    assert!(hidden.meetings.contains("meeting-1"));
    assert!(
        hidden
            .transcripts
            .contains("/save/2026-07-18/transcript.txt")
    );
    assert!(hidden.report_runs.contains("run-1"));
    assert!(hidden.legacy_reports.contains("report-1"));

    let restored = store
        .set_list_visibility(
            &save_root,
            &SetListVisibilityRequest {
                targets: request.targets,
                hidden: false,
            },
        )
        .expect("restore mixed targets");

    assert_eq!(restored, Default::default());
}

#[test]
fn list_visibility_rejects_blank_targets_without_changing_registry() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let app_data = tmp.path().join("app-data");
    let store = AppPersistence::new(&app_data);
    let save_root = tmp.path().join("save-root");

    let error = store
        .set_list_visibility(
            &save_root,
            &SetListVisibilityRequest {
                targets: vec![
                    visibility_target(ListVisibilityKind::Meeting, "meeting-1"),
                    visibility_target(ListVisibilityKind::Transcript, "   "),
                ],
                hidden: true,
            },
        )
        .expect_err("blank target must fail");

    assert!(error.to_string().contains("cannot be blank"));
    assert!(!app_data.join("list-visibility.json").exists());
}

#[test]
fn list_visibility_normalizes_tilde_and_relative_segments() {
    let Some(home) = std::env::var_os("HOME").map(std::path::PathBuf::from) else {
        return;
    };
    let tmp = tempfile::tempdir().expect("tempdir");
    let app_data = tmp.path().join("app-data");
    let store = AppPersistence::new(&app_data);

    store
        .set_list_visibility(
            std::path::Path::new("~/WakeNote/../WakeNote/recordings"),
            &SetListVisibilityRequest {
                targets: vec![visibility_target(ListVisibilityKind::Meeting, "meeting-1")],
                hidden: true,
            },
        )
        .expect("hide under tilde root");

    let registry: serde_json::Value = serde_json::from_slice(
        &std::fs::read(app_data.join("list-visibility.json")).expect("visibility registry"),
    )
    .expect("registry json");
    let expected = home
        .join("WakeNote/recordings")
        .to_string_lossy()
        .into_owned();

    assert!(
        registry["roots"]
            .as_object()
            .expect("root map")
            .contains_key(&expected)
    );
}

#[test]
fn list_visibility_corrupt_registry_fails_open_without_rewriting() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let app_data = tmp.path().join("app-data");
    std::fs::create_dir_all(&app_data).expect("app data dir");
    let registry_path = app_data.join("list-visibility.json");
    let corrupt = b"{not-json";
    std::fs::write(&registry_path, corrupt).expect("corrupt registry");
    let store = AppPersistence::new(app_data);

    assert!(
        store
            .load_list_visibility(tmp.path().join("save-root").as_path())
            .is_err()
    );
    assert_eq!(
        std::fs::read(registry_path).expect("registry remains"),
        corrupt
    );
}

#[test]
fn list_visibility_rejects_unsupported_registry_version() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let app_data = tmp.path().join("app-data");
    std::fs::create_dir_all(&app_data).expect("app data dir");
    std::fs::write(
        app_data.join("list-visibility.json"),
        r#"{"version":2,"roots":{}}"#,
    )
    .expect("future registry");
    let store = AppPersistence::new(app_data);

    let error = store
        .load_list_visibility(tmp.path().join("save-root").as_path())
        .expect_err("future version must fail");

    assert!(
        error
            .to_string()
            .contains("unsupported list visibility version 2")
    );
}

#[cfg(unix)]
#[test]
fn persistence_files_are_private_after_creation_and_overwrite() {
    use std::os::unix::fs::PermissionsExt;
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("app-data");
    let store = AppPersistence::new(&root);
    for _ in 0..2 {
        store.save_settings(&AppSettings::default()).unwrap();
        store.save_openai_api_key("test-only").unwrap();
        store.save_openrouter_api_key("test-only").unwrap();
        store.save_soniox_api_key("test-only").unwrap();
        store
            .save_custom_endpoint(
                EndpointKind::Transcription,
                "https://stt.example.com/v1",
                "whisper-1",
                "test-only",
            )
            .unwrap();
        store
            .save_custom_endpoint(
                EndpointKind::Chat,
                "https://chat.example.com/v1",
                "model",
                "test-only",
            )
            .unwrap();
        assert_eq!(
            std::fs::metadata(&root).unwrap().permissions().mode() & 0o777,
            0o700
        );
        for name in [
            "settings.json",
            "openai-secrets.json",
            "openrouter-secrets.json",
            "soniox-secrets.json",
            "custom-endpoint-secrets.json",
            "chat-endpoint-secrets.json",
        ] {
            let path = root.join(name);
            assert_eq!(
                std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
                0o600
            );
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o644)).unwrap();
        }
    }
}

#[cfg(unix)]
#[test]
fn backend_startup_restricts_legacy_private_files() {
    use std::os::unix::fs::PermissionsExt;
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("app-data");
    std::fs::create_dir(&root).unwrap();
    std::fs::set_permissions(&root, std::fs::Permissions::from_mode(0o755)).unwrap();
    for name in [
        "openai-secrets.json",
        "openrouter-secrets.json",
        "soniox-secrets.json",
    ] {
        let path = root.join(name);
        std::fs::write(&path, r#"{"api_key":"test-only"}"#).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o644)).unwrap();
    }
    AppBackend::load_from_dir(&root).unwrap();
    assert_eq!(
        std::fs::metadata(&root).unwrap().permissions().mode() & 0o777,
        0o700
    );
    for name in [
        "openai-secrets.json",
        "openrouter-secrets.json",
        "soniox-secrets.json",
    ] {
        assert_eq!(
            std::fs::metadata(root.join(name))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
    }
}

#[cfg(unix)]
#[test]
fn atomic_write_never_follows_a_predictable_temporary_symlink() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("app-data");
    std::fs::create_dir(&root).unwrap();
    let unrelated = temp.path().join("unrelated.txt");
    std::fs::write(&unrelated, "untouched").unwrap();
    std::os::unix::fs::symlink(&unrelated, root.join("settings.tmp")).unwrap();
    AppPersistence::new(&root)
        .save_settings(&AppSettings::default())
        .unwrap();
    assert_eq!(std::fs::read_to_string(unrelated).unwrap(), "untouched");
}

#[cfg(unix)]
#[test]
fn backend_rejects_a_symlinked_private_storage_directory() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("app-data");
    let target = temp.path().join("other");
    std::fs::create_dir(&target).unwrap();
    std::os::unix::fs::symlink(target, &root).unwrap();
    assert!(AppBackend::load_from_dir(root).is_err());
}

#[test]
fn custom_endpoint_accepts_common_base_url_forms_and_rejects_unusable_ones() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());

    for (entered, saved) in [
        (" https://stt.example.com/v1 ", "https://stt.example.com/v1"),
        ("https://stt.example.com/v1/", "https://stt.example.com/v1"),
        (
            "https://stt.example.com/v1/audio/transcriptions",
            "https://stt.example.com/v1",
        ),
        ("http://192.168.0.10:8000", "http://192.168.0.10:8000"),
    ] {
        let endpoint = store
            .save_custom_endpoint(EndpointKind::Transcription, entered, " whisper-1 ", "")
            .expect(entered);
        assert_eq!(endpoint.base_url, saved);
        assert_eq!(endpoint.model, "whisper-1");
    }

    let before = store
        .load_custom_endpoint(EndpointKind::Transcription)
        .expect("load");
    for (base_url, model) in [
        ("", "whisper-1"),
        ("stt.example.com/v1", "whisper-1"),
        ("ftp://stt.example.com/v1", "whisper-1"),
        ("https://user:secret@stt.example.com/v1", "whisper-1"),
        ("https://stt.example.com/v1?key=secret", "whisper-1"),
        ("https://stt.example.com/v1", "  "),
    ] {
        let error = store
            .save_custom_endpoint(EndpointKind::Transcription, base_url, model, "")
            .expect_err(base_url);
        assert!(!error.to_string().contains("secret"), "{error}");
    }
    assert_eq!(
        store
            .load_custom_endpoint(EndpointKind::Transcription)
            .expect("load"),
        before
    );
}

#[test]
fn custom_endpoint_key_stays_with_the_server_it_was_entered_for() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let store = AppPersistence::new(tmp.path());
    let key = |base_url: &str, api_key: &str| {
        store
            .save_custom_endpoint(EndpointKind::Transcription, base_url, "whisper-1", api_key)
            .expect(base_url)
            .api_key
    };

    assert_eq!(
        key("https://a.example.com/v1", "first").as_deref(),
        Some("first")
    );
    assert_eq!(
        key("https://a.example.com/v2", "").as_deref(),
        Some("first")
    );
    assert_eq!(
        key("https://a.example.com/v2", "second").as_deref(),
        Some("second")
    );
    assert_eq!(key("https://b.example.com/v2", ""), None);

    assert_eq!(
        key("https://a.example.com/v2", "third").as_deref(),
        Some("third")
    );
    assert_eq!(key("http://a.example.com/v2", ""), None);

    store
        .delete_custom_endpoint(EndpointKind::Transcription)
        .expect("delete");
    store
        .delete_custom_endpoint(EndpointKind::Transcription)
        .expect("delete twice");
    assert_eq!(
        store
            .load_custom_endpoint(EndpointKind::Transcription)
            .expect("load"),
        None
    );
}

#[test]
fn chat_preferences_migrate_independently_and_keys_stay_private_to_their_origin() {
    use wakenote::llm::LlmReportKind;
    use wakenote::settings::ChatProvider::{Custom, OpenRouter};

    let tmp = tempfile::tempdir().unwrap();
    let settings_file = tmp.path().join("settings.json");
    std::fs::write(
        &settings_file,
        r#"{"openrouter_model":"router","text_transform_model":"fast"}"#,
    )
    .unwrap();
    let mut backend = AppBackend::load_from_dir(tmp.path()).unwrap();
    let original = backend.settings();
    assert_eq!(original.text_transform_provider, OpenRouter);
    assert_eq!(original.summary_provider, OpenRouter);
    assert_eq!(original.detailed_report_provider, OpenRouter);
    assert_eq!(original.effective_text_transform_model(), "fast");
    let settings = backend
        .try_update_settings(SettingsPatch {
            summary_provider: Some(Custom),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(LlmReportKind::Summary.provider(&settings), Custom);
    assert_eq!(
        LlmReportKind::DetailedReport.provider(&settings),
        OpenRouter
    );
    assert_eq!(settings.text_transform_provider, OpenRouter);

    let save = |url, key| backend.save_custom_endpoint(EndpointKind::Chat, url, "model", key);
    let status = save("https://chat.example/v1", "private-value").unwrap();
    assert!(status.api_key_configured);
    assert!(
        !serde_json::to_string(&status)
            .unwrap()
            .contains("private-value")
    );
    assert!(
        !std::fs::read_to_string(settings_file)
            .unwrap()
            .contains("private-value")
    );
    assert!(
        save("https://chat.example/v2", "")
            .unwrap()
            .api_key_configured
    );
    assert!(save("https://chat.example/v1?token=private", "").is_err());
    assert!(
        !save("https://chat.example:8443/v1", "")
            .unwrap()
            .api_key_configured
    );
}

#[test]
fn saved_writing_styles_become_the_mode_that_does_the_same() {
    let tmp = tempfile::tempdir().unwrap();
    let store = AppPersistence::new(tmp.path());
    let load = |saved: &str| {
        std::fs::write(tmp.path().join("settings.json"), saved).unwrap();
        store.load_settings().unwrap().unwrap()
    };
    for (saved, dictation, transcription) in [
        (r#"{}"#, "standard", "standard"),
        (r#"{"dictation_style":"custom"}"#, "clean", "standard"),
        (r#"{"dictation_style":"off"}"#, "standard", "standard"),
        (r#"{"dictation_natural_wording":true}"#, "clean", "standard"),
        (
            r#"{"dictation_translation_enabled":true}"#,
            "standard",
            "standard",
        ),
        (
            r#"{"dictation_style":"formal","dictation_post_processing_enabled":true}"#,
            "business",
            "standard",
        ),
        (
            r#"{"dictation_style":"casual","dictation_post_processing_enabled":false,"transcription_post_processing_enabled":true}"#,
            "standard",
            "casual",
        ),
        (
            r#"{"dictation_style":"off","dictation_post_processing_enabled":true}"#,
            "clean",
            "standard",
        ),
    ] {
        let settings = load(saved);
        assert_eq!(settings.dictation_mode, dictation, "{saved}");
        assert_eq!(settings.transcription_mode, transcription, "{saved}");
        assert!(settings.custom_modes.is_empty(), "{saved}");
        store.save_settings(&settings).unwrap();
        let again = store.load_settings().unwrap().unwrap();
        assert_eq!(again.dictation_mode, dictation, "{saved}");
        assert_eq!(again.transcription_mode, transcription, "{saved}");
    }
}

#[test]
fn saved_instructions_become_a_custom_mode_and_an_edited_prompt() {
    let tmp = tempfile::tempdir().unwrap();
    let store = AppPersistence::new(tmp.path());
    std::fs::write(
        tmp.path().join("settings.json"),
        r#"{"dictation_style":"custom","dictation_custom_instructions":" Use bullets ","enhance_prompt_system_prompt":"My format"}"#,
    )
    .unwrap();
    let mut settings = store.load_settings().unwrap().unwrap();
    assert_eq!(settings.dictation_mode, "custom");
    let custom = settings.output_mode("custom").unwrap();
    assert_eq!(
        (custom.name.as_str(), custom.prompt.as_str()),
        ("Custom", "Use bullets")
    );
    assert_eq!(settings.output_mode("prompt").unwrap().prompt, "My format");

    // Saving writes the new fields only, so a later choice is not overwritten.
    settings.apply_patch(SettingsPatch {
        dictation_mode: Some("standard".into()),
        custom_modes: Some(Vec::new()),
        ..Default::default()
    });
    store.save_settings(&settings).unwrap();
    let saved = store.load_settings().unwrap().unwrap();
    assert_eq!(saved.dictation_mode, "standard");
    assert!(saved.custom_modes.is_empty());
}

#[test]
fn the_default_next_mode_shortcut_yields_to_the_dictation_shortcuts() {
    let tmp = tempfile::tempdir().unwrap();
    let store = AppPersistence::new(tmp.path());
    for (saved, expected) in [
        (r#"{}"#, "ctrl+alt+m"),
        (r#"{"dictation_shortcut":"ctrl+shift"}"#, "ctrl+alt+m"),
        (r#"{"dictation_shortcut":"ctrl+alt"}"#, ""),
        (r#"{"enhance_prompt_shortcut":"ctrl+alt+m"}"#, ""),
        (r#"{"mode_cycle_shortcut":""}"#, ""),
    ] {
        std::fs::write(tmp.path().join("settings.json"), saved).unwrap();
        let settings = store.load_settings().unwrap().unwrap();
        assert_eq!(settings.mode_cycle_shortcut, expected, "{saved}");
    }
}
