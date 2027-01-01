use async_trait::async_trait;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tokio_util::sync::CancellationToken;

use wakenote::commands::RecentTranscript;
use wakenote::llm::{
    ChatClient, ChatTarget, LlmCompletionReason, LlmGenerateError, LlmGenerateRequest,
    LlmProgressStage, LlmReportHistoryItem, LlmReportKind, ReportMeeting, build_chat_request_body,
    export_llm_report, format_transcripts_for_llm,
    generate_transcript_report_with_client_and_progress,
    generate_transcript_report_with_client_progress_and_cancel, list_llm_report_history,
    load_llm_report_history_detail, parse_chat_response, parse_quality_evaluation,
    render_prompt_template,
};
use wakenote::recorder::ChunkSource;
use wakenote::settings::{AppSettings, SettingsPatch};

fn transcript(path: &str, recorded_at: &str, text: &str) -> RecentTranscript {
    RecentTranscript {
        transcript_path: path.to_string(),
        audio_path: None,
        recorded_at: recorded_at.to_string(),
        text: text.to_string(),
        source: ChunkSource::Microphone,
        source_label: None,
        device_id: None,
        device_name: None,
        microphone_slot: None,
    }
}

#[test]
fn prompt_template_replaces_all_supported_placeholders() {
    let rendered = render_prompt_template(
        "{{date_range}} / {{selected_count}} / {{language}}\n{{transcripts}}",
        "2026-07-13 10:00 - 2026-07-13 11:00",
        2,
        "ko",
        "10:00 hello\n11:00 world",
    );

    assert_eq!(
        rendered,
        "2026-07-13 10:00 - 2026-07-13 11:00 / 2 / ko\n10:00 hello\n11:00 world"
    );
}

#[test]
fn transcript_context_formats_entries_with_date_range() {
    let entries = vec![
        transcript(
            "/tmp/WakeNote/20260713/100000.txt",
            "2026-07-13T10:00:00+09:00",
            "first note",
        ),
        transcript(
            "/tmp/WakeNote/20260713/110000.txt",
            "2026-07-13T11:00:00+09:00",
            "second note",
        ),
    ];

    let context = format_transcripts_for_llm(&entries);

    assert_eq!(
        context.date_range,
        "2026-07-13T10:00:00+09:00 - 2026-07-13T11:00:00+09:00"
    );
    assert_eq!(context.selected_count, 2);
    assert!(context.transcripts.contains("[2026-07-13T10:00:00+09:00]"));
    assert!(context.transcripts.contains("first note"));
    assert!(context.transcripts.contains("second note"));
}

#[test]
fn openrouter_evaluation_request_separates_system_rules_from_untrusted_report_data() {
    let body = build_chat_request_body(
        "z-ai/glm-5.2",
        "Judge the report against the success criteria.",
        "Transcript and candidate report",
    );

    assert_eq!(body["messages"][0]["role"], "system");
    assert_eq!(
        body["messages"][0]["content"],
        "Judge the report against the success criteria."
    );
    assert_eq!(body["messages"][1]["role"], "user");
    assert_eq!(
        body["messages"][1]["content"],
        "Transcript and candidate report"
    );
}

#[test]
fn openrouter_response_parser_extracts_usage_and_provider_reported_cost() {
    let body = r#"{
      "choices": [
        { "message": { "role": "assistant", "content": "report body" } }
      ],
      "usage": {
        "prompt_tokens": 120,
        "completion_tokens": 30,
        "total_tokens": 150,
        "cost": 0.00125
      }
    }"#;

    let response = parse_chat_response(body).unwrap();

    assert_eq!(response.content, "report body");
    let usage = response.usage.expect("usage");
    assert_eq!(usage.prompt_tokens, 120);
    assert_eq!(usage.completion_tokens, 30);
    assert_eq!(usage.total_tokens, 150);
    assert_eq!(usage.cost, Some(0.00125));
}

#[test]
fn malformed_usage_does_not_discard_an_otherwise_valid_completion() {
    let body = r#"{
      "choices": [
        { "message": { "role": "assistant", "content": "report body" } }
      ],
      "usage": { "prompt_tokens": "unknown" }
    }"#;

    let response = parse_chat_response(body).unwrap();

    assert_eq!(response.content, "report body");
    assert!(response.usage.is_none());
}

#[test]
fn incomplete_or_filtered_chat_completions_are_rejected_without_exposing_content() {
    for finish_reason in ["length", "content_filter", "error"] {
        let body = format!(
            r#"{{"choices":[{{"finish_reason":"{finish_reason}","message":{{"content":"private partial output"}}}}]}}"#
        );

        let error = parse_chat_response(&body).unwrap_err();

        assert!(error.contains("incomplete"), "{error}");
        assert!(!error.contains("private partial output"), "{error}");
    }
}

#[test]
fn complete_chat_finish_reasons_and_missing_finish_reason_are_accepted() {
    for choice in [
        r#"{"finish_reason":"stop","message":{"content":"complete report"}}"#,
        r#"{"finish_reason":null,"message":{"content":"complete report"}}"#,
        r#"{"message":{"content":"complete report"}}"#,
    ] {
        let body = format!(r#"{{"choices":[{choice}]}}"#);
        assert_eq!(
            parse_chat_response(&body).unwrap().content,
            "complete report"
        );
    }
}

#[derive(Clone)]
struct ScriptedClient {
    prompts: Arc<Mutex<Vec<String>>>,
    requests: Arc<Mutex<Vec<serde_json::Value>>>,
    responses: Arc<Mutex<VecDeque<String>>>,
}

impl ScriptedClient {
    fn new(responses: impl IntoIterator<Item = &'static str>) -> Self {
        Self {
            prompts: Arc::new(Mutex::new(Vec::new())),
            requests: Arc::new(Mutex::new(Vec::new())),
            responses: Arc::new(Mutex::new(
                responses
                    .into_iter()
                    .map(openrouter_response)
                    .collect::<VecDeque<_>>(),
            )),
        }
    }

    fn from_raw(responses: impl IntoIterator<Item = String>) -> Self {
        Self {
            prompts: Arc::new(Mutex::new(Vec::new())),
            requests: Arc::new(Mutex::new(Vec::new())),
            responses: Arc::new(Mutex::new(responses.into_iter().collect::<VecDeque<_>>())),
        }
    }
}

#[async_trait]
impl ChatClient for ScriptedClient {
    async fn chat(&self, _target: &ChatTarget, body: serde_json::Value) -> Result<String, String> {
        let prompt = body["messages"]
            .as_array()
            .and_then(|messages| messages.last())
            .and_then(|message| message["content"].as_str())
            .expect("prompt")
            .to_string();
        self.prompts.lock().expect("lock").push(prompt);
        self.requests.lock().expect("lock").push(body);
        self.responses
            .lock()
            .expect("lock")
            .pop_front()
            .ok_or_else(|| "unexpected OpenRouter call".to_string())
    }
}

fn openrouter_response(content: &str) -> String {
    serde_json::json!({
        "choices": [{ "message": { "role": "assistant", "content": content } }]
    })
    .to_string()
}

fn openrouter_response_with_usage(
    content: &str,
    prompt_tokens: u64,
    completion_tokens: u64,
    cost: f64,
) -> String {
    serde_json::json!({
        "choices": [{ "message": { "role": "assistant", "content": content } }],
        "usage": {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
            "cost": cost,
        }
    })
    .to_string()
}

fn generation_settings(save_root: &std::path::Path, max_iterations: u8) -> AppSettings {
    let mut settings = AppSettings::default();
    settings.apply_patch(SettingsPatch {
        save_root: Some(save_root.to_string_lossy().to_string()),
        llm_max_iterations: Some(max_iterations),
        ..Default::default()
    });
    settings
}

#[derive(Clone)]
struct PendingClient {
    dropped: Arc<AtomicBool>,
}

struct DropSignal(Arc<AtomicBool>);

impl Drop for DropSignal {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Release);
    }
}

#[async_trait]
impl ChatClient for PendingClient {
    async fn chat(&self, _target: &ChatTarget, _body: serde_json::Value) -> Result<String, String> {
        let _signal = DropSignal(self.dropped.clone());
        std::future::pending::<Result<String, String>>().await
    }
}

struct UnexpectedClient;

#[async_trait]
impl ChatClient for UnexpectedClient {
    async fn chat(&self, _target: &ChatTarget, _body: serde_json::Value) -> Result<String, String> {
        panic!("HTTP must not start after run progress persistence fails");
    }
}

#[tokio::test]
async fn progress_persistence_failure_stops_before_http() {
    let temp = tempfile::tempdir().unwrap();
    let settings = generation_settings(temp.path(), 3);
    let cancellation = CancellationToken::new();

    let error = generate_transcript_report_with_client_progress_and_cancel(
        &settings,
        &ChatTarget::OpenRouter("sk-or-test".into()),
        generation_request(LlmReportKind::Summary),
        &UnexpectedClient,
        &cancellation,
        |_| Err("Could not persist report run progress".into()),
    )
    .await
    .unwrap_err();

    assert_eq!(
        error,
        LlmGenerateError::Failed("Could not persist report run progress".into())
    );
    assert!(!temp.path().join("reports").exists());
}

#[tokio::test]
async fn cancellation_drops_the_in_flight_http_future_without_saving() {
    let temp = tempfile::tempdir().unwrap();
    let settings = generation_settings(temp.path(), 3);
    let dropped = Arc::new(AtomicBool::new(false));
    let client = PendingClient {
        dropped: dropped.clone(),
    };
    let cancellation = CancellationToken::new();
    let cancellation_for_task = cancellation.clone();

    let task = tokio::spawn(async move {
        generate_transcript_report_with_client_progress_and_cancel(
            &settings,
            &ChatTarget::OpenRouter("sk-or-test".into()),
            generation_request(LlmReportKind::Summary),
            &client,
            &cancellation_for_task,
            |_| Ok(()),
        )
        .await
    });
    tokio::task::yield_now().await;
    cancellation.cancel();

    let error = task.await.unwrap().unwrap_err();

    assert_eq!(error, LlmGenerateError::Cancelled);
    assert!(dropped.load(Ordering::Acquire));
    assert!(!temp.path().join("reports").exists());
}

#[tokio::test]
async fn cancellation_during_completion_event_removes_persisted_report() {
    let temp = tempfile::tempdir().unwrap();
    let settings = generation_settings(temp.path(), 1);
    let client = ScriptedClient::new([
        "complete draft",
        r#"{"success":true,"feedback":"Complete."}"#,
    ]);
    let cancellation = CancellationToken::new();
    let cancellation_from_progress = cancellation.clone();

    let error = generate_transcript_report_with_client_progress_and_cancel(
        &settings,
        &ChatTarget::OpenRouter("sk-or-test".into()),
        generation_request(LlmReportKind::Summary),
        &client,
        &cancellation,
        move |event| {
            if event.stage == LlmProgressStage::Completed {
                cancellation_from_progress.cancel();
            }
            Ok(())
        },
    )
    .await
    .unwrap_err();

    assert_eq!(error, LlmGenerateError::Cancelled);
    assert!(
        list_llm_report_history(temp.path().to_str().unwrap())
            .unwrap()
            .is_empty()
    );
}

fn generation_request(kind: LlmReportKind) -> LlmGenerateRequest {
    LlmGenerateRequest {
        kind,
        transcripts: vec![transcript(
            "/tmp/WakeNote/20260713/100000.txt",
            "2026-07-13T10:00:00+09:00",
            "summarize me",
        )],
        meeting: None,
        run_id: Some("report-run-1".to_string()),
    }
}

#[tokio::test]
async fn generation_stops_after_the_first_successful_quality_evaluation() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let settings = generation_settings(tmp.path(), 30);
    let client = ScriptedClient::from_raw([
        openrouter_response_with_usage("first complete draft", 100, 40, 0.001),
        openrouter_response_with_usage(
            r#"{"success":true,"feedback":"All requested sections are complete and grounded."}"#,
            80,
            20,
            0.0005,
        ),
    ]);
    let progress = Arc::new(Mutex::new(Vec::new()));
    let progress_events = progress.clone();

    let result = generate_transcript_report_with_client_and_progress(
        &settings,
        &ChatTarget::OpenRouter("sk-or-test".into()),
        generation_request(LlmReportKind::Summary),
        &client,
        move |event| progress_events.lock().expect("lock").push(event),
    )
    .await
    .unwrap();

    assert_eq!(result.content, "first complete draft");
    assert_eq!(result.iterations_used, 1);
    assert_eq!(result.max_iterations, 30);
    assert!(result.success_criteria_met);
    assert_eq!(
        result.completion_reason,
        LlmCompletionReason::SuccessCriteriaMet
    );
    assert_eq!(client.prompts.lock().expect("lock").len(), 2);
    assert_eq!(
        progress
            .lock()
            .expect("lock")
            .iter()
            .map(|event| event.stage)
            .collect::<Vec<_>>(),
        vec![
            LlmProgressStage::Preparing,
            LlmProgressStage::Generating,
            LlmProgressStage::Evaluating,
            LlmProgressStage::Saving,
            LlmProgressStage::Completed,
        ]
    );
    assert_eq!(result.usage.request_count, 2);
    assert_eq!(result.usage.prompt_tokens, Some(180));
    assert_eq!(result.usage.completion_tokens, Some(60));
    assert_eq!(result.usage.total_tokens, Some(240));
    assert_eq!(result.usage.cost, Some(0.0015));
}

#[tokio::test]
async fn generation_refines_with_quality_feedback_and_stops_when_the_second_draft_passes() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let settings = generation_settings(tmp.path(), 5);
    let client = ScriptedClient::new([
        "incomplete draft",
        r#"{"success":false,"feedback":"Add the missing action items."}"#,
        "complete revised draft",
        r#"{"success":true,"feedback":"The missing action items are now included."}"#,
    ]);

    let result = generate_transcript_report_with_client_and_progress(
        &settings,
        &ChatTarget::OpenRouter("sk-or-test".into()),
        generation_request(LlmReportKind::DetailedReport),
        &client,
        |_| {},
    )
    .await
    .unwrap();

    assert_eq!(result.content, "complete revised draft");
    assert_eq!(result.iterations_used, 2);
    assert!(result.success_criteria_met);
    let prompts = client.prompts.lock().expect("lock");
    assert_eq!(prompts.len(), 4);
    assert!(prompts[2].contains("Add the missing action items."));
    assert!(prompts[2].contains("incomplete draft"));
    drop(prompts);
    let requests = client.requests.lock().expect("lock");
    assert_eq!(requests[0]["messages"][0]["role"], "system");
    assert_eq!(requests[2]["messages"][0]["role"], "system");
    let refinement_payload: serde_json::Value =
        serde_json::from_str(requests[2]["messages"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        refinement_payload["quality_feedback"],
        "Add the missing action items."
    );
    assert_eq!(refinement_payload["current_draft"], "incomplete draft");
    assert!(
        refinement_payload["transcript_data"]
            .as_str()
            .unwrap()
            .contains("summarize me")
    );
}

#[tokio::test]
async fn generation_returns_the_latest_draft_with_an_explicit_incomplete_status_at_the_limit() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let settings = generation_settings(tmp.path(), 2);
    let client = ScriptedClient::new([
        "draft one",
        r#"{"success":false,"feedback":"Missing decisions."}"#,
        "draft two",
        r#"{"success":false,"feedback":"Evidence notes are still incomplete."}"#,
    ]);
    let progress = Arc::new(Mutex::new(Vec::new()));
    let progress_events = progress.clone();

    let result = generate_transcript_report_with_client_and_progress(
        &settings,
        &ChatTarget::OpenRouter("sk-or-test".into()),
        generation_request(LlmReportKind::DetailedReport),
        &client,
        move |event| progress_events.lock().expect("lock").push(event),
    )
    .await
    .unwrap();

    assert_eq!(result.content, "draft two");
    assert_eq!(result.iterations_used, 2);
    assert_eq!(result.max_iterations, 2);
    assert!(!result.success_criteria_met);
    assert_eq!(
        result.completion_reason,
        LlmCompletionReason::MaxIterationsReached
    );
    assert_eq!(
        result.quality_feedback,
        "Evidence notes are still incomplete."
    );
    assert_eq!(client.prompts.lock().expect("lock").len(), 4);
    assert_eq!(
        progress.lock().expect("lock").last().unwrap().message,
        "Maximum iterations reached; saved the latest draft"
    );
}

#[test]
fn quality_evaluation_parser_accepts_a_json_code_fence() {
    let evaluation = parse_quality_evaluation(
        "```json\n{\"success\":false,\"feedback\":\"Add evidence notes.\"}\n```",
    )
    .unwrap();

    assert!(!evaluation.success);
    assert_eq!(evaluation.feedback, "Add evidence notes.");
}

#[tokio::test]
async fn a_draft_is_kept_when_a_later_step_fails() {
    for (responses, draft, passes, feedback) in [
        (
            vec!["draft", "not json"],
            "draft",
            1,
            "This draft was not checked. The model did not answer the check in the expected form",
        ),
        (
            vec!["draft"],
            "draft",
            1,
            "This draft was not checked. unexpected OpenRouter call",
        ),
        (
            vec!["draft", r#"{"success":false,"feedback":"Add owners."}"#],
            "draft",
            1,
            "Add owners. The next pass failed: unexpected OpenRouter call",
        ),
    ] {
        let tmp = tempfile::tempdir().expect("tempdir");
        let settings = generation_settings(tmp.path(), 3);
        let client = ScriptedClient::new(responses);
        let progress = Arc::new(Mutex::new(Vec::new()));
        let progress_events = progress.clone();

        let result = generate_transcript_report_with_client_and_progress(
            &settings,
            &ChatTarget::OpenRouter("sk-or-test".into()),
            generation_request(LlmReportKind::Summary),
            &client,
            move |event| progress_events.lock().expect("lock").push(event),
        )
        .await
        .unwrap();

        assert_eq!(result.content, draft);
        assert_eq!(result.iterations_used, passes);
        assert!(!result.success_criteria_met);
        assert_eq!(result.completion_reason, LlmCompletionReason::StoppedEarly);
        assert_eq!(result.quality_feedback, feedback);
        let events = progress.lock().expect("lock");
        assert_eq!(events.last().unwrap().stage, LlmProgressStage::StoppedEarly);
        assert!(std::path::Path::new(&result.report_path.unwrap()).exists());
    }
}

#[tokio::test]
async fn a_report_without_a_draft_fails_and_saves_nothing() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let settings = generation_settings(tmp.path(), 3);
    let client = ScriptedClient::new([]);
    let error = generate_transcript_report_with_client_and_progress(
        &settings,
        &ChatTarget::OpenRouter("sk-or-test".into()),
        generation_request(LlmReportKind::Summary),
        &client,
        |_| {},
    )
    .await
    .unwrap_err();
    assert_eq!(error, "unexpected OpenRouter call");
    assert!(!tmp.path().join("reports").exists());
}

#[tokio::test]
async fn every_pass_over_a_meeting_asks_for_the_times_of_its_passages() {
    let prompts_for = |text: &str, meeting: bool| {
        let mut request = generation_request(LlmReportKind::Summary);
        request.transcripts[0].text = text.into();
        request.meeting = meeting.then(|| ReportMeeting {
            id: "design-sync".into(),
            title: "Design sync".into(),
        });
        async move {
            let tmp = tempfile::tempdir().expect("tempdir");
            let client = ScriptedClient::new([
                "draft",
                r#"{"success":false,"feedback":"Add the decision."}"#,
                "revised draft",
                r#"{"success":true,"feedback":"Complete."}"#,
            ]);
            generate_transcript_report_with_client_and_progress(
                &generation_settings(tmp.path(), 2),
                &ChatTarget::OpenRouter("sk-or-test".into()),
                request,
                &client,
                |_| {},
            )
            .await
            .unwrap();
            let prompts = client.prompts.lock().expect("lock").clone();
            assert_eq!(prompts.len(), 4);
            prompts
                .iter()
                .filter(|prompt| prompt.contains("such as [4:16], copied exactly"))
                .count()
        }
    };

    // Drafting, checking, revising, and checking again.
    assert_eq!(prompts_for("[4:16] Speaker A: Ship it.", true).await, 4);
    // Without times to copy, a model would make them up.
    assert_eq!(prompts_for("[laughs] Ship it.", true).await, 0);
    assert_eq!(prompts_for("[4:16] Ship it.", false).await, 0);
}

#[tokio::test]
async fn generated_report_is_persisted_and_available_as_history_detail() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let settings = generation_settings(tmp.path(), 1);
    let client = ScriptedClient::from_raw([
        openrouter_response_with_usage("persist me", 100, 25, 0.001),
        openrouter_response_with_usage(
            r#"{"success":true,"feedback":"Complete."}"#,
            50,
            10,
            0.0002,
        ),
    ]);

    let result = generate_transcript_report_with_client_and_progress(
        &settings,
        &ChatTarget::OpenRouter("sk-or-test".into()),
        LlmGenerateRequest {
            meeting: Some(ReportMeeting {
                id: "design-sync".into(),
                title: "Design sync".into(),
            }),
            ..generation_request(LlmReportKind::DetailedReport)
        },
        &client,
        |_| {},
    )
    .await
    .unwrap();
    let report_path = result.report_path.as_deref().expect("report path");

    assert!(report_path.replace('\\', "/").contains("/reports/"));
    assert!(report_path.ends_with("-detailed-report.md"));
    assert_eq!(std::fs::read_to_string(report_path).unwrap(), "persist me");

    let history = list_llm_report_history(tmp.path().to_str().unwrap()).unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].report_id, result.report_id);
    assert_eq!(history[0].kind, LlmReportKind::DetailedReport);
    assert_eq!(history[0].selected_count, Some(1));
    assert_eq!(history[0].meeting.as_ref().unwrap().id, "design-sync");
    assert_eq!(history[0].usage.as_ref().unwrap().total_tokens, Some(185));
    assert!(!history[0].legacy);

    let detail =
        load_llm_report_history_detail(tmp.path().to_str().unwrap(), &result.report_id).unwrap();
    assert_eq!(detail.content, "persist me");
    assert_eq!(detail.item.quality_feedback.as_deref(), Some("Complete."));
}

#[test]
fn history_discovers_legacy_markdown_without_sidecar_metadata() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let reports = tmp.path().join("reports");
    std::fs::create_dir_all(&reports).unwrap();
    std::fs::write(
        reports.join("20260712-091500-summary.md"),
        "# Earlier summary",
    )
    .unwrap();

    let history = list_llm_report_history(tmp.path().to_str().unwrap()).unwrap();

    assert_eq!(history.len(), 1);
    assert_eq!(history[0].report_id, "20260712-091500-summary");
    assert_eq!(history[0].kind, LlmReportKind::Summary);
    assert!(history[0].legacy);
    assert!(history[0].usage.is_none());
    let detail =
        load_llm_report_history_detail(tmp.path().to_str().unwrap(), "20260712-091500-summary")
            .unwrap();
    assert_eq!(detail.content, "# Earlier summary");
}

#[test]
fn history_sorts_rfc3339_timestamps_by_instant_across_offsets() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let reports = tmp.path().join("reports");
    std::fs::create_dir_all(&reports).unwrap();
    let older_path = reports.join("20260713-100000-summary.md");
    let newer_path = reports.join("20260713-110000-summary.md");
    std::fs::write(&older_path, "# Older").unwrap();
    std::fs::write(&newer_path, "# Newer").unwrap();

    for (path, created_at) in [
        (&older_path, "2026-01-01T01:30:00+02:00"),
        (&newer_path, "2026-01-01T00:45:00+00:00"),
    ] {
        let report_id = path.file_stem().unwrap().to_string_lossy().to_string();
        let item = LlmReportHistoryItem {
            report_id,
            kind: LlmReportKind::Summary,
            created_at: created_at.to_string(),
            file_name: path.file_name().unwrap().to_string_lossy().to_string(),
            report_path: path.to_string_lossy().to_string(),
            model: None,
            iterations_used: None,
            max_iterations: None,
            success_criteria_met: None,
            completion_reason: None,
            quality_feedback: None,
            selected_count: None,
            date_range: None,
            usage: None,
            meeting: None,
            legacy: false,
        };
        std::fs::write(
            path.with_extension("json"),
            serde_json::to_vec_pretty(&item).unwrap(),
        )
        .unwrap();
    }

    let history = list_llm_report_history(tmp.path().to_str().unwrap()).unwrap();

    assert_eq!(history[0].report_id, "20260713-110000-summary");
    assert_eq!(history[1].report_id, "20260713-100000-summary");
}

#[test]
fn report_export_copies_previous_markdown_and_rejects_path_traversal_ids() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let reports = tmp.path().join("reports");
    std::fs::create_dir_all(&reports).unwrap();
    std::fs::write(
        reports.join("20260712-091500-summary.md"),
        "# Earlier summary",
    )
    .unwrap();
    let destination = tmp.path().join("downloaded-summary.md");

    let exported = export_llm_report(
        tmp.path().to_str().unwrap(),
        "20260712-091500-summary",
        destination.to_str().unwrap(),
    )
    .unwrap();

    assert_eq!(exported, destination.to_string_lossy());
    assert_eq!(
        std::fs::read_to_string(destination).unwrap(),
        "# Earlier summary"
    );
    let error =
        load_llm_report_history_detail(tmp.path().to_str().unwrap(), "../settings").unwrap_err();
    assert!(error.contains("Invalid report id"));
}

async fn chat_server(
    replies: Vec<(u16, String)>,
) -> (
    String,
    tokio::task::JoinHandle<Vec<(String, serde_json::Value)>>,
) {
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base_url = format!("http://{}/gateway/v1", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        let mut requests = Vec::new();
        for (status, response) in replies {
            let (stream, _) = listener.accept().await.unwrap();
            let mut reader = BufReader::new(stream);
            let mut head = String::new();
            while !head.ends_with("\r\n\r\n") {
                assert_ne!(reader.read_line(&mut head).await.unwrap(), 0);
            }
            let head = head.to_ascii_lowercase();
            let length = head
                .lines()
                .find_map(|line| line.strip_prefix("content-length: "))
                .unwrap()
                .parse()
                .unwrap();
            let mut body = vec![0; length];
            reader.read_exact(&mut body).await.unwrap();
            requests.push((head, serde_json::from_slice(&body).unwrap()));
            let message = format!(
                "HTTP/1.1 {status} Test\r\nLocation: /other\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{response}",
                response.len()
            );
            reader
                .get_mut()
                .write_all(message.as_bytes())
                .await
                .unwrap();
        }
        requests
    });
    (base_url, server)
}

#[tokio::test]
async fn custom_chat_routes_dictation_and_both_reports_including_quality_checks() {
    use wakenote::cloud_transcription::EndpointKind;
    use wakenote::commands::AppBackend;
    use wakenote::llm::ReqwestChatClient;
    use wakenote::settings::ChatProvider;
    use wakenote::text_transform::{dictation_transform_request, transform_text_with_client};

    let root = tempfile::tempdir().unwrap();
    let mut backend = AppBackend::load_from_dir(root.path()).unwrap();
    let (base, server) = chat_server(
        [
            "edited",
            "summary",
            r#"{"success":true,"feedback":"complete"}"#,
            "draft",
            r#"{"success":false,"feedback":"add evidence"}"#,
            "report",
            r#"{"success":true,"feedback":"complete"}"#,
        ]
        .map(|text| (200, openrouter_response(text)))
        .to_vec(),
    )
    .await;
    backend
        .save_custom_endpoint(
            EndpointKind::Chat,
            &format!("{base}/chat/completions/"),
            "chat-model",
            "chat-test",
        )
        .unwrap();
    backend
        .try_update_settings(SettingsPatch {
            save_root: Some(root.path().to_string_lossy().into_owned()),
            text_transform_provider: Some(ChatProvider::Custom),
            summary_provider: Some(ChatProvider::Custom),
            detailed_report_provider: Some(ChatProvider::Custom),
            dictation_mode: Some("clean".into()),
            ..Default::default()
        })
        .unwrap();
    let backend = AppBackend::load_from_dir(root.path()).unwrap();
    let settings = backend.settings();
    let client = ReqwestChatClient::default();
    let edited = transform_text_with_client(
        &client,
        &settings,
        &backend
            .chat_target(settings.text_transform_provider)
            .unwrap(),
        &dictation_transform_request(&settings, "um please edit").unwrap(),
        &CancellationToken::new(),
    )
    .await
    .unwrap();
    assert_eq!(edited.text, "edited");
    assert_eq!(edited.model, "chat-model");
    for (kind, expected) in [
        (LlmReportKind::Summary, "summary"),
        (LlmReportKind::DetailedReport, "report"),
    ] {
        let result = generate_transcript_report_with_client_and_progress(
            &settings,
            &backend.chat_target(kind.provider(&settings)).unwrap(),
            generation_request(kind),
            &client,
            |_| {},
        )
        .await
        .unwrap();
        assert_eq!(result.content, expected);
        assert_eq!(result.model, "chat-model");
        assert_eq!(result.usage.cost, None);
    }
    let history = list_llm_report_history(&settings.save_root).unwrap();
    assert_eq!(history.len(), 2);
    assert!(
        history
            .iter()
            .all(|report| report.model.as_deref() == Some("chat-model"))
    );
    let requests = tokio::time::timeout(std::time::Duration::from_secs(5), server)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(requests.len(), 7);
    for (head, body) in requests {
        assert!(head.starts_with("post /gateway/v1/chat/completions http/1.1"));
        assert!(head.contains("authorization: bearer chat-test\r\n"));
        assert!(!head.contains("http-referer:"));
        assert_eq!(body["model"], "chat-model");
        assert_eq!(body["messages"][0]["role"], "system");
        assert!(body.get("reasoning").is_none());
    }
}

#[tokio::test]
async fn keyless_chat_never_borrows_another_key_or_follows_redirects() {
    use wakenote::cloud_transcription::EndpointKind;
    use wakenote::commands::AppBackend;
    use wakenote::llm::ReqwestChatClient;
    use wakenote::settings::ChatProvider;

    let root = tempfile::tempdir().unwrap();
    let backend = AppBackend::load_from_dir(root.path()).unwrap();
    backend.save_openrouter_api_key("router-test").unwrap();
    backend
        .save_custom_endpoint(
            EndpointKind::Transcription,
            "https://audio.example/v1",
            "audio",
            "audio-test",
        )
        .unwrap();
    assert!(backend.chat_target(ChatProvider::Custom).is_err());
    let (base, server) = chat_server(vec![(307, "private text".into())]).await;
    backend
        .save_custom_endpoint(EndpointKind::Chat, &base, "local", "")
        .unwrap();
    let target = backend.chat_target(ChatProvider::Custom).unwrap();
    let error = ReqwestChatClient::default()
        .chat(&target, serde_json::json!({}))
        .await
        .unwrap_err();
    assert_eq!(error, "Chat endpoint request failed with HTTP 307");
    assert!(!server.await.unwrap()[0].0.contains("authorization:"));
    backend.delete_custom_endpoint(EndpointKind::Chat).unwrap();
    assert!(backend.chat_target(ChatProvider::Custom).is_err());
    assert!(backend.chat_target(ChatProvider::OpenRouter).is_ok());
    assert!(
        backend
            .custom_endpoint_status(EndpointKind::Transcription)
            .unwrap()
            .unwrap()
            .api_key_configured
    );
}

#[tokio::test]
async fn preview_and_dictation_send_the_same_corrected_text_and_only_relevant_spellings() {
    use wakenote::cloud_transcription::CustomEndpoint;
    use wakenote::llm::ReqwestChatClient;
    use wakenote::settings::{DictionaryEntry, TranscriptionLanguage};
    use wakenote::text_transform::{
        TextTransformKind, TextTransformRequest, dictation_transform_request,
        transform_text_with_client,
    };

    let raw = "어 웨이크노트 v2는 3시 아니 4시에 배포할까요?";
    let corrected = "어 WakeNote v2는 3시 아니 4시에 배포할까요?";
    let expected = "Should we release WakeNote v2 at 4?";
    let (base_url, server) = chat_server(vec![(200, openrouter_response(expected)); 2]).await;
    let chat = ChatTarget::Custom(CustomEndpoint {
        base_url,
        model: "writer".into(),
        api_key: None,
    });
    let settings = AppSettings {
        dictation_mode: "writing".into(),
        dictation_natural_wording: true,
        dictation_translation_enabled: true,
        dictation_translation_language: TranscriptionLanguage::En,
        dictionary: vec![
            DictionaryEntry {
                id: "product".into(),
                term: "WakeNote".into(),
                aliases: vec!["웨이크노트".into()],
                enabled: true,
            },
            DictionaryEntry {
                id: "unrelated".into(),
                term: "Private name".into(),
                aliases: vec![],
                enabled: true,
            },
            DictionaryEntry {
                id: "disabled".into(),
                term: "v2".into(),
                aliases: vec![],
                enabled: false,
            },
        ],
        ..Default::default()
    };
    let preview: TextTransformRequest = serde_json::from_value(serde_json::json!({
        "kind": "dictation", "text": raw, "target_language": null,
    }))
    .unwrap();
    let live = dictation_transform_request(&settings, corrected).unwrap();
    let client = ReqwestChatClient::default();
    for request in [&preview, &live] {
        let result = transform_text_with_client(
            &client,
            &settings,
            &chat,
            request,
            &CancellationToken::new(),
        )
        .await
        .unwrap();
        assert_eq!(result.kind, request.kind);
        assert_eq!(result.text, expected);
        assert_eq!(result.target_language, Some(TranscriptionLanguage::En));
    }
    assert_eq!(preview.kind, TextTransformKind::Dictation);
    assert_eq!(preview.text, raw);
    let requests = server.await.unwrap();
    let body = &requests[0].1;
    assert_eq!(body, &requests[1].1);
    assert_eq!(body["model"], "writer");
    let system = body["messages"][0]["content"].as_str().unwrap();
    assert!(system.contains("paragraphs"));
    assert!(system.contains("Use natural wording"));
    assert!(system.contains("Write the final text in English"));
    assert!(system.ends_with("spell them exactly like this: WakeNote."));
    assert_eq!(
        body["messages"][1]["content"],
        format!("<text>\n{corrected}\n</text>")
    );
    assert!(!body.to_string().contains("Private name"));
}

#[tokio::test]
async fn queue_edits_once_before_final_delivery_and_keeps_originals_local() {
    use wakenote::cloud_transcription::EndpointKind;
    use wakenote::commands::AppBackend;
    use wakenote::output_modes::OutputMode;
    use wakenote::queue::{QueueActivityKind, QueueIssueSeverity, TranscriptionQueue};
    use wakenote::recorder::ChunkMetadata;
    use wakenote::settings::ChatProvider;
    use wakenote::transcription::{
        Transcriber, TranscriptionError, TranscriptionRequest, TranscriptionWorker,
    };

    struct Speech;
    impl Transcriber for Speech {
        fn transcribe(&self, _: TranscriptionRequest<'_>) -> Result<String, TranscriptionError> {
            Ok("어 다음 주에 배포해요".into())
        }
    }

    let (url, server) = chat_server(vec![
        (200, openrouter_response("다음 주에 배포해요.")),
        (503, "private error".into()),
    ])
    .await;
    tokio::task::spawn_blocking(move || {
        let temp = tempfile::tempdir().unwrap();
        let mut backend = AppBackend::load_from_dir(temp.path()).unwrap();
        backend
            .save_custom_endpoint(EndpointKind::Chat, &url, "editor", "")
            .unwrap();
        let path = temp.path().join("clip.wav");
        std::fs::write(&path, b"audio").unwrap();
        std::fs::write(
            path.with_extension("json"),
            include_bytes!("fixtures/live-transcript.json"),
        )
        .unwrap();
        let mut queue = TranscriptionQueue::new();
        queue.enqueue_file(&path, "whisper-medium");
        let mut job = queue.start_next().unwrap();
        let worker = TranscriptionWorker::new(Speech);
        for (enabled, kind, edited, warning) in [
            (false, QueueActivityKind::LiveTranscription, false, false),
            (true, QueueActivityKind::Dictation, false, false),
            (true, QueueActivityKind::LiveTranscription, true, false),
            (true, QueueActivityKind::LiveTranscription, false, true),
        ] {
            job.activity_kind = kind;
            backend
                .try_update_settings(SettingsPatch {
                    text_transform_provider: Some(ChatProvider::Custom),
                    transcription_mode: Some(if enabled { "mine" } else { "standard" }.into()),
                    dictation_mode: Some("business".into()),
                    dictation_translation_enabled: Some(true),
                    custom_modes: Some(vec![OutputMode {
                        id: "mine".into(),
                        name: "Mine".into(),
                        prompt: "Keep polite Korean".into(),
                    }]),
                    ..Default::default()
                })
                .unwrap();
            let raw = "어 다음 주에 배포해요";
            let expected = if edited {
                "다음 주에 배포해요."
            } else {
                raw
            };
            let outcome = worker
                .process_started_job_with_edit(
                    &job,
                    |text| {
                        backend
                            .prepare_transcription_edit(text)?
                            .map(|edit| edit.run(|| false))
                            .transpose()
                    },
                    |execution| assert_eq!(execution.text, expected),
                )
                .unwrap();
            assert_eq!(outcome.issue.is_some(), warning);
            if let Some(issue) = outcome.issue {
                assert_eq!(issue.severity, QueueIssueSeverity::Warning);
                assert!(issue.message.contains("503"));
                assert!(!issue.message.contains("private error"));
            }
            assert_eq!(
                std::fs::read_to_string(path.with_extension("txt"))
                    .unwrap()
                    .trim(),
                expected
            );
            let meta: ChunkMetadata =
                serde_json::from_slice(&std::fs::read(path.with_extension("json")).unwrap())
                    .unwrap();
            assert_eq!(meta.transcript_text.as_deref(), Some(expected));
            assert_eq!(
                meta.original_transcript_text.as_deref(),
                edited.then_some(raw)
            );
        }
    })
    .await
    .unwrap();
    let calls = tokio::time::timeout(std::time::Duration::from_secs(5), server)
        .await
        .unwrap()
        .unwrap();
    for (_, body) in calls {
        assert_eq!(body["model"], "editor");
        assert!(
            body["messages"][0]["content"]
                .as_str()
                .unwrap()
                .contains("Keep polite Korean")
        );
        assert_eq!(
            body["messages"][1]["content"],
            "<text>\n어 다음 주에 배포해요\n</text>"
        );
    }
}
