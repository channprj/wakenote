use async_trait::async_trait;
use std::future::Future;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::Semaphore;
use wakenote::commands::RecentTranscript;
use wakenote::llm::{
    ChatClient, ChatTarget, LlmCompletionReason, LlmGenerateRequest, LlmGenerateResponse,
    LlmProgressEvent, LlmProgressStage, LlmReportKind, LlmUsageTotals, ReportMeeting,
};
use wakenote::llm_runs::{
    LlmReportRunRecord, LlmReportRunSnapshot, LlmReportRunStatus, LlmRunRuntime, LlmRunStore,
    llm_now, run_llm_reports,
};
use wakenote::recorder::ChunkSource;
use wakenote::settings::AppSettings;

fn request() -> LlmGenerateRequest {
    LlmGenerateRequest {
        kind: LlmReportKind::Summary,
        transcripts: vec![RecentTranscript {
            transcript_path: "/tmp/WakeNote/20260718/090000.txt".into(),
            audio_path: None,
            recorded_at: "2026-07-18T09:00:00+09:00".into(),
            text: "Exact retry evidence".into(),
            source: ChunkSource::Microphone,
            source_label: None,
            device_id: None,
            device_name: None,
            microphone_slot: None,
        }],
        meeting: None,
        run_id: None,
    }
}

fn successful_response(run_id: &str) -> LlmGenerateResponse {
    LlmGenerateResponse {
        run_id: run_id.into(),
        content: "completed body".into(),
        iterations_used: 1,
        max_iterations: 3,
        success_criteria_met: true,
        completion_reason: LlmCompletionReason::SuccessCriteriaMet,
        quality_feedback: "Complete".into(),
        model: "z-ai/glm-5.2".into(),
        report_id: "completed-report".into(),
        usage: LlmUsageTotals {
            request_count: 2,
            prompt_tokens: Some(10),
            completion_tokens: Some(5),
            total_tokens: Some(15),
            cost: Some(0.001),
        },
        report_path: Some("/tmp/completed-report.md".into()),
    }
}

#[test]
fn run_store_round_trips_private_request_but_public_snapshot_omits_it() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());
    let record = LlmReportRunRecord::queued(
        "llm-report-test-1".into(),
        None,
        request(),
        "z-ai/glm-5.2".into(),
        3,
        "2026-07-18T00:00:00Z".into(),
    );

    store.write(&record).unwrap();
    let loaded = store.load("llm-report-test-1").unwrap();
    let snapshot = loaded.snapshot();
    let runs_dir = temp.path().join("reports").join(".runs");

    assert_eq!(loaded.request.transcripts[0].text, "Exact retry evidence");
    assert_eq!(snapshot.selected_count, 1);
    assert_eq!(snapshot.run_id, "llm-report-test-1");
    assert_eq!(snapshot.status, LlmReportRunStatus::Queued);
    assert!(snapshot.progress.is_empty());
    let public_json = serde_json::to_string(&snapshot).unwrap();
    assert!(!public_json.contains("Exact retry evidence"));
    assert!(!public_json.contains("090000.txt"));
    assert!(runs_dir.join("llm-report-test-1.json").exists());
    assert!(!runs_dir.join("llm-report-test-1.json.tmp").exists());
}

#[test]
fn recovery_marks_non_terminal_records_failed_and_retryable() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());
    let mut record = LlmReportRunRecord::queued(
        "llm-report-test-2".into(),
        None,
        request(),
        "z-ai/glm-5.2".into(),
        3,
        "2026-07-18T00:00:00Z".into(),
    );
    record.mark_running("2026-07-18T00:00:01Z");
    store.write(&record).unwrap();

    let recovered = store.recover_interrupted("2026-07-18T00:05:00Z").unwrap();

    assert_eq!(recovered.len(), 1);
    assert_eq!(recovered[0].status, LlmReportRunStatus::Failed);
    assert_eq!(
        recovered[0].error.as_deref(),
        Some("WakeNote closed before this report finished")
    );
    assert!(recovered[0].revision > record.snapshot.revision);
}

#[test]
fn delayed_startup_recovery_skips_runs_updated_after_launch_cutoff() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());
    let mut old = LlmReportRunRecord::queued(
        "llm-report-before-launch".into(),
        None,
        request(),
        "z-ai/glm-5.2".into(),
        3,
        "2026-07-18T00:00:00Z".into(),
    );
    old.mark_running("2026-07-18T00:01:00Z");
    store.write(&old).unwrap();
    let mut fresh = LlmReportRunRecord::queued(
        "llm-report-after-launch".into(),
        None,
        request(),
        "z-ai/glm-5.2".into(),
        3,
        "2026-07-18T00:06:00Z".into(),
    );
    fresh.mark_running("2026-07-18T00:07:00Z");
    store.write(&fresh).unwrap();

    let recovered = store
        .recover_interrupted_before("2026-07-18T00:10:00Z", "2026-07-18T00:05:00Z")
        .unwrap();

    assert_eq!(recovered.len(), 1);
    assert_eq!(recovered[0].run_id, "llm-report-before-launch");
    assert_eq!(
        store
            .load("llm-report-after-launch")
            .unwrap()
            .snapshot
            .status,
        LlmReportRunStatus::Running
    );
}

#[test]
fn run_store_rejects_path_traversal_ids() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());

    let error = store.load("../settings").unwrap_err();

    assert!(error.contains("Invalid report run id"));
}

#[test]
fn cancelled_run_rejects_late_progress_and_completion() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());
    let mut runtime = LlmRunRuntime::default();
    let started = runtime
        .start(
            &store,
            request(),
            None,
            "z-ai/glm-5.2",
            3,
            "2026-07-18T00:00:00Z",
        )
        .unwrap();
    let stopping = runtime
        .request_cancel(&store, &started.run_id, "2026-07-18T00:00:01Z")
        .unwrap();
    assert_eq!(stopping.status, LlmReportRunStatus::Stopping);
    runtime
        .finish_cancelled(&store, &started.run_id, "2026-07-18T00:00:01Z")
        .unwrap();

    let ignored = runtime
        .progress(
            &store,
            LlmProgressEvent {
                run_id: started.run_id.clone(),
                stage: LlmProgressStage::Generating,
                iteration: 1,
                max_iterations: 3,
                message: "Late event".into(),
                detail: None,
            },
            "2026-07-18T00:00:02Z",
        )
        .unwrap();

    assert!(ignored.is_none());
    assert_eq!(
        store.load(&started.run_id).unwrap().snapshot.status,
        LlmReportRunStatus::Cancelled
    );

    let accepted = runtime
        .complete(
            &store,
            &started.run_id,
            &successful_response(&started.run_id),
            "2026-07-18T00:00:02Z",
        )
        .unwrap();

    assert!(accepted.is_none());
    assert_eq!(
        store.load(&started.run_id).unwrap().snapshot.status,
        LlmReportRunStatus::Cancelled
    );
}

#[test]
fn accepted_progress_is_persisted_in_arrival_order() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());
    let mut runtime = LlmRunRuntime::default();
    let started = runtime
        .start(
            &store,
            request(),
            None,
            "z-ai/glm-5.2",
            3,
            "2026-07-18T00:00:00Z",
        )
        .unwrap();

    for (stage, message) in [
        (LlmProgressStage::Preparing, "Preparing input"),
        (LlmProgressStage::Generating, "Drafting report"),
        (LlmProgressStage::Evaluating, "Checking success criteria"),
    ] {
        runtime
            .progress(
                &store,
                LlmProgressEvent {
                    run_id: started.run_id.clone(),
                    stage,
                    iteration: 1,
                    max_iterations: 3,
                    message: message.into(),
                    detail: None,
                },
                "2026-07-18T00:00:01Z",
            )
            .unwrap();
    }

    let progress = store.load(&started.run_id).unwrap().snapshot.progress;
    assert_eq!(
        progress
            .iter()
            .map(|event| event.message.as_str())
            .collect::<Vec<_>>(),
        vec![
            "Preparing input",
            "Drafting report",
            "Checking success criteria"
        ]
    );
}

#[test]
fn retry_clones_exact_input_under_a_new_linked_run() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());
    let mut runtime = LlmRunRuntime::default();
    let meeting = Some(ReportMeeting {
        id: "design-sync".into(),
        title: "Design sync".into(),
    });
    let first = runtime
        .start(
            &store,
            LlmGenerateRequest {
                meeting: meeting.clone(),
                ..request()
            },
            None,
            "z-ai/glm-5.2",
            3,
            "2026-07-18T00:00:00Z",
        )
        .unwrap();
    runtime
        .fail(
            &store,
            &first.run_id,
            "OpenRouter unavailable",
            "2026-07-18T00:00:01Z",
        )
        .unwrap();

    let retry = runtime
        .retry(
            &store,
            store.load(&first.run_id).unwrap(),
            "z-ai/glm-5.2",
            3,
            "2026-07-18T00:00:02Z",
        )
        .unwrap();
    let retry_record = store.load(&retry.run_id).unwrap();

    assert_ne!(retry.run_id, first.run_id);
    assert_eq!(retry.parent_run_id.as_deref(), Some(first.run_id.as_str()));
    assert_eq!(retry.meeting, meeting);
    assert_eq!(
        retry_record.request.transcripts[0].text,
        "Exact retry evidence"
    );
    assert_eq!(
        retry_record.request.run_id.as_deref(),
        Some(retry.run_id.as_str())
    );
}

#[test]
fn stopping_run_rejects_completion_until_cancelled_cleanup_finishes() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());
    let mut runtime = LlmRunRuntime::default();
    let started = runtime
        .start(
            &store,
            request(),
            None,
            "z-ai/glm-5.2",
            3,
            "2026-07-18T00:00:00Z",
        )
        .unwrap();
    let stopping = runtime
        .request_cancel(&store, &started.run_id, "2026-07-18T00:00:01Z")
        .unwrap();

    let completion = runtime
        .complete(
            &store,
            &started.run_id,
            &successful_response(&started.run_id),
            "2026-07-18T00:00:02Z",
        )
        .unwrap();

    assert!(completion.is_none());
    assert_eq!(stopping.status, LlmReportRunStatus::Stopping);
    assert_eq!(
        store.load(&started.run_id).unwrap().snapshot.status,
        LlmReportRunStatus::Stopping
    );
    let cancelled = runtime
        .finish_cancelled(&store, &started.run_id, "2026-07-18T00:00:03Z")
        .unwrap()
        .unwrap();
    assert_eq!(cancelled.status, LlmReportRunStatus::Cancelled);
}

#[test]
fn stopping_run_converts_a_late_failure_to_cancelled() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());
    let mut runtime = LlmRunRuntime::default();
    let started = runtime
        .start(
            &store,
            request(),
            None,
            "z-ai/glm-5.2",
            3,
            "2026-07-18T00:00:00Z",
        )
        .unwrap();
    runtime
        .request_cancel(&store, &started.run_id, "2026-07-18T00:00:01Z")
        .unwrap();

    let terminal = runtime
        .fail(
            &store,
            &started.run_id,
            "HTTP closed while stopping",
            "2026-07-18T00:00:02Z",
        )
        .unwrap()
        .unwrap();

    assert_eq!(terminal.status, LlmReportRunStatus::Cancelled);
    assert!(runtime.active().is_none());
}

#[test]
fn completed_run_rejects_late_cancellation() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());
    let mut runtime = LlmRunRuntime::default();
    let started = runtime
        .start(
            &store,
            request(),
            None,
            "z-ai/glm-5.2",
            3,
            "2026-07-18T00:00:00Z",
        )
        .unwrap();
    let completed = runtime
        .complete(
            &store,
            &started.run_id,
            &successful_response(&started.run_id),
            "2026-07-18T00:00:01Z",
        )
        .unwrap()
        .unwrap();

    let late_cancel = runtime
        .request_cancel(&store, &started.run_id, "2026-07-18T00:00:02Z")
        .unwrap();

    assert_eq!(completed.status, LlmReportRunStatus::Completed);
    assert_eq!(late_cancel.status, LlmReportRunStatus::Completed);
    assert_eq!(
        store.load(&started.run_id).unwrap().snapshot.status,
        LlmReportRunStatus::Completed
    );
}

/// Stands in for the AI server: each request waits for one `answer`.
#[derive(Clone)]
struct GatedClient {
    answers: Arc<Semaphore>,
    calls: Arc<AtomicUsize>,
}

#[async_trait]
impl ChatClient for GatedClient {
    async fn chat(&self, target: &ChatTarget, body: serde_json::Value) -> Result<String, String> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        self.answers.acquire().await.unwrap().forget();
        if matches!(target, ChatTarget::OpenRouter(key) if key == "rejected") {
            return Err("OpenRouter API returned HTTP 401".into());
        }
        let content = if body.to_string().contains("success") {
            r#"{"success":true,"feedback":"Complete."}"#
        } else {
            "# Notes"
        };
        Ok(serde_json::json!({ "choices": [{ "message": { "content": content } }] }).to_string())
    }
}

/// The app around the reports: settings, a server, and what the window hears.
struct Desk {
    temp: tempfile::TempDir,
    runtime: Arc<Mutex<LlmRunRuntime>>,
    settings: Arc<Mutex<(AppSettings, Option<String>)>>,
    client: GatedClient,
    events: Arc<Mutex<Vec<(String, LlmReportRunStatus)>>>,
}

impl Desk {
    fn new() -> Self {
        let settings = AppSettings {
            llm_max_iterations: 1,
            ..Default::default()
        };
        Self {
            temp: tempfile::tempdir().unwrap(),
            runtime: Arc::default(),
            settings: Arc::new(Mutex::new((settings, Some("key".into())))),
            client: GatedClient {
                answers: Arc::new(Semaphore::new(0)),
                calls: Arc::default(),
            },
            events: Arc::default(),
        }
    }

    fn root(&self) -> &Path {
        self.temp.path()
    }

    fn store(&self) -> LlmRunStore {
        LlmRunStore::new(self.root())
    }

    /// As the command does: accept the run, then see to it that someone works.
    fn ask(&self, request: LlmGenerateRequest) -> LlmReportRunSnapshot {
        let asked = self
            .runtime
            .lock()
            .unwrap()
            .start(&self.store(), request, None, "asked/model", 3, &llm_now())
            .unwrap();
        tokio::spawn(self.worker());
        asked
    }

    fn worker(&self) -> impl Future<Output = ()> + Send + 'static {
        let (runtime, settings) = (self.runtime.clone(), self.settings.clone());
        let (client, events) = (self.client.clone(), self.events.clone());
        async move {
            run_llm_reports(
                &runtime,
                &client,
                |_| {
                    let (settings, key) = settings.lock().unwrap().clone();
                    let key = key.ok_or("Add an OpenRouter API key in Settings → Integrations")?;
                    Ok((settings, ChatTarget::OpenRouter(key)))
                },
                |run| {
                    let mut events = events.lock().unwrap();
                    let event = (run.run_id.clone(), run.status);
                    if events.last() != Some(&event) {
                        events.push(event);
                    }
                },
            )
            .await;
        }
    }

    fn cancel(&self, run: &LlmReportRunSnapshot) -> LlmReportRunSnapshot {
        self.runtime
            .lock()
            .unwrap()
            .request_cancel(&self.store(), &run.run_id, &llm_now())
            .unwrap()
    }

    fn saved(&self, run: &LlmReportRunSnapshot) -> LlmReportRunSnapshot {
        self.store().load(&run.run_id).unwrap().snapshot
    }

    fn answer_all(&self) {
        self.client.answers.add_permits(100);
    }

    async fn until(&self, what: &str, done: impl Fn() -> bool) {
        for _ in 0..400 {
            if done() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        panic!(
            "never came: {what}; events {:?}",
            self.events.lock().unwrap()
        );
    }

    async fn until_status(&self, run: &LlmReportRunSnapshot, status: LlmReportRunStatus) {
        self.until(&format!("{status:?}"), || self.saved(run).status == status)
            .await;
    }

    async fn until_idle(&self) {
        self.until("idle", || self.runtime.lock().unwrap().active().is_none())
            .await;
    }
}

#[tokio::test]
async fn a_second_report_waits_and_starts_when_the_first_ends() {
    let desk = Desk::new();
    let first = desk.ask(request());
    let second = desk.ask(request());
    let third = desk.ask(request());

    assert_eq!(first.status, LlmReportRunStatus::Running);
    assert_eq!(second.status, LlmReportRunStatus::Queued);
    assert_eq!(third.status, LlmReportRunStatus::Queued);
    desk.until("the first request", || {
        desk.client.calls.load(Ordering::SeqCst) == 1
    })
    .await;
    assert_eq!(desk.saved(&second).status, LlmReportRunStatus::Queued);

    desk.answer_all();
    desk.until_status(&third, LlmReportRunStatus::Completed)
        .await;
    desk.until_idle().await;

    use LlmReportRunStatus::{Completed, Running};
    let order: Vec<_> = [&first, &second, &third]
        .iter()
        .flat_map(|run| [Running, Completed].map(|status| (run.run_id.clone(), status)))
        .collect();
    assert_eq!(*desk.events.lock().unwrap(), order);
    // Two requests each, so no report was written twice.
    assert_eq!(desk.client.calls.load(Ordering::SeqCst), 6);
}

#[tokio::test]
async fn cancelling_a_waiting_report_ends_it_at_once() {
    let desk = Desk::new();
    let first = desk.ask(request());
    let second = desk.ask(request());
    let third = desk.ask(request());

    assert_eq!(desk.cancel(&second).status, LlmReportRunStatus::Cancelled);
    assert_eq!(desk.cancel(&second).status, LlmReportRunStatus::Cancelled);
    desk.answer_all();
    desk.until_status(&third, LlmReportRunStatus::Completed)
        .await;

    assert_eq!(desk.saved(&first).status, LlmReportRunStatus::Completed);
    assert_eq!(desk.saved(&second).status, LlmReportRunStatus::Cancelled);
    assert!(desk.saved(&second).started_at.is_none());
}

#[tokio::test]
async fn cancelling_the_running_report_starts_the_next() {
    let desk = Desk::new();
    let first = desk.ask(request());
    let second = desk.ask(request());
    desk.until("the first request", || {
        desk.client.calls.load(Ordering::SeqCst) == 1
    })
    .await;

    assert_eq!(desk.cancel(&first).status, LlmReportRunStatus::Stopping);
    desk.until_status(&first, LlmReportRunStatus::Cancelled)
        .await;
    desk.until_status(&second, LlmReportRunStatus::Running)
        .await;
    desk.answer_all();
    desk.until_status(&second, LlmReportRunStatus::Completed)
        .await;
    assert!(desk.saved(&first).report_id.is_none());
}

#[tokio::test]
async fn a_failed_report_does_not_hold_up_the_next() {
    let desk = Desk::new();
    desk.settings.lock().unwrap().1 = Some("rejected".into());
    let first = desk.ask(request());
    let second = desk.ask(request());
    desk.until("the first request", || {
        desk.client.calls.load(Ordering::SeqCst) == 1
    })
    .await;
    desk.settings.lock().unwrap().1 = Some("key".into());
    desk.answer_all();

    desk.until_status(&second, LlmReportRunStatus::Completed)
        .await;
    let failed = desk.saved(&first);
    assert_eq!(failed.status, LlmReportRunStatus::Failed);
    assert!(failed.error.unwrap().contains("HTTP 401"));
}

#[tokio::test]
async fn a_waiting_report_uses_the_settings_of_its_turn() {
    let desk = Desk::new();
    let first = desk.ask(request());
    let keyless = desk.ask(request());
    let last = desk.ask(request());
    desk.until("the first request", || {
        desk.client.calls.load(Ordering::SeqCst) == 1
    })
    .await;

    desk.settings.lock().unwrap().1 = None;
    desk.client.answers.add_permits(2);
    desk.until_status(&first, LlmReportRunStatus::Completed)
        .await;
    desk.until_status(&keyless, LlmReportRunStatus::Failed)
        .await;
    desk.until_status(&last, LlmReportRunStatus::Failed).await;
    assert_eq!(
        desk.saved(&keyless).error.as_deref(),
        Some("Add an OpenRouter API key in Settings → Integrations")
    );
    assert_eq!(desk.client.calls.load(Ordering::SeqCst), 2);

    let blocking = desk.ask(request());
    let waiting = desk.ask(request());
    {
        let mut settings = desk.settings.lock().unwrap();
        settings.0.openrouter_model = "later/model".into();
        settings.0.llm_max_iterations = 5;
        settings.1 = Some("key".into());
    }
    desk.until_status(&blocking, LlmReportRunStatus::Running)
        .await;
    assert_eq!(desk.saved(&waiting).model, "asked/model");
    desk.answer_all();
    desk.until_status(&waiting, LlmReportRunStatus::Completed)
        .await;
    let done = desk.saved(&waiting);
    assert_eq!(
        (done.model.as_str(), done.max_iterations),
        ("later/model", 5)
    );
}

#[tokio::test]
async fn a_report_whose_meeting_was_deleted_meanwhile_fails() {
    let desk = Desk::new();
    let about = |id: &str| LlmGenerateRequest {
        meeting: Some(ReportMeeting {
            id: id.into(),
            title: "Design sync".into(),
        }),
        ..request()
    };
    let folder = desk.root().join("meetings").join("deleted");
    std::fs::create_dir_all(&folder).unwrap();
    desk.ask(request());
    let deleted = desk.ask(about("deleted"));
    // Run again, for a meeting that was gone already.
    let long_gone = desk.ask(about("long-gone"));
    std::fs::remove_dir(&folder).unwrap();
    desk.answer_all();

    desk.until_status(&long_gone, LlmReportRunStatus::Completed)
        .await;
    let failed = desk.saved(&deleted);
    assert_eq!(failed.status, LlmReportRunStatus::Failed);
    assert_eq!(
        failed.error.as_deref(),
        Some("The meeting was deleted before this report started")
    );
}

#[tokio::test]
async fn a_report_stays_in_the_folder_it_was_asked_for_in() {
    let desk = Desk::new();
    desk.ask(request());
    let second = desk.ask(request());
    let third = desk.ask(request());
    let elsewhere = tempfile::tempdir().unwrap();
    desk.settings.lock().unwrap().0.save_root = elsewhere.path().to_string_lossy().into();

    let cancelled = desk
        .runtime
        .lock()
        .unwrap()
        .request_cancel(
            &LlmRunStore::new(elsewhere.path()),
            &third.run_id,
            &llm_now(),
        )
        .unwrap();
    assert_eq!(cancelled.status, LlmReportRunStatus::Cancelled);
    desk.answer_all();
    desk.until_status(&second, LlmReportRunStatus::Completed)
        .await;
    let report = desk.saved(&second).report_path.unwrap();
    assert!(Path::new(&report).starts_with(desk.root()), "{report}");
}

#[tokio::test]
async fn a_run_that_cannot_be_saved_does_not_hold_up_the_next() {
    let desk = Desk::new();
    let first = desk.ask(request());
    let second = desk.ask(request());
    desk.until("the first request", || {
        desk.client.calls.load(Ordering::SeqCst) == 1
    })
    .await;
    let record = desk
        .root()
        .join(format!("reports/.runs/{}.json", first.run_id));
    std::fs::remove_file(record).unwrap();
    desk.answer_all();
    desk.until_status(&second, LlmReportRunStatus::Completed)
        .await;
}

#[tokio::test]
async fn waiting_reports_end_as_interrupted_after_a_quit() {
    let desk = Desk::new();
    let first = desk.ask(request());
    let second = desk.ask(request());

    let after = LlmRunStore::new(desk.root());
    let recovered = after
        .recover_interrupted_before(&llm_now(), &llm_now())
        .unwrap();
    assert_eq!(recovered.len(), 2);
    for run in [&first, &second] {
        let saved = desk.saved(run);
        assert_eq!(saved.status, LlmReportRunStatus::Failed);
        assert_eq!(
            saved.error.as_deref(),
            Some("WakeNote closed before this report finished")
        );
    }
    // Nobody works on it any more, and it can run again.
    let mut runtime = LlmRunRuntime::default();
    let again = runtime
        .retry(
            &after,
            after.load(&second.run_id).unwrap(),
            "m",
            1,
            &llm_now(),
        )
        .unwrap();
    assert_eq!(again.status, LlmReportRunStatus::Running);
}

#[test]
fn a_run_that_nobody_works_on_can_be_cancelled() {
    let temp = tempfile::tempdir().unwrap();
    let store = LlmRunStore::new(temp.path());
    let orphan = LlmRunRuntime::default()
        .start(&store, request(), None, "m", 1, &llm_now())
        .unwrap();
    let cancelled = LlmRunRuntime::default()
        .request_cancel(&store, &orphan.run_id, &llm_now())
        .unwrap();
    assert_eq!(cancelled.status, LlmReportRunStatus::Cancelled);
}
