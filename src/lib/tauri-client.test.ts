import { describe, expect, it, vi } from "vitest";
import { defaultLevelSnapshot, mockSnapshot } from "./app-state";
import { devFixtures } from "./dev-fixtures";
import {
  chooseSaveRoot,
  revealSaveFolder,
  cancelActivityJob,
  cancelModelDownload,
  cancelCurrentTranscription,
  cancelDictation,
  cancelLlmReport,
  deleteModel,
  deleteOpenRouterApiKey,
  deleteOpenAiApiKey,
  deleteSonioxApiKey,
  downloadModel,
  enqueueBacklog,
  enqueueAudioFiles,
  listLlmReportHistory,
  listLlmReportRuns,
  listMeetings,
  loadLlmReportHistoryDetail,
  loadDictationState,
  loadListVisibility,
  loadSnapshot,
  loadTranscriptDays,
  loadTranscriptsForDay,
  processNextTranscription,
  regenerateTranscript,
  meetingDetail,
  nameMeetingSpeaker,
  renameMeeting,
  reprocessJobs,
  trashActivityJobs,
  trashMeetings,
  trashTranscripts,
  openTranscriptFolder,
  retryJob,
  retryLlmReport,
  saveOpenRouterApiKey,
  saveOpenAiApiKey,
  saveSonioxApiKey,
  saveCustomEndpoint,
  deleteCustomEndpoint,
  saveChatEndpoint,
  deleteChatEndpoint,
  saveSettingsPatch,
  setListVisibility,
  setMicrophoneInputVolume,
  skipJob,
  startLiveCapture,
  startLlmReport,
  stopLiveCapture,
  startSourceCapture,
  stopSourceCapture,
  subscribeLlmReportRuns,
  loadRecognizedSources,
  loadSourceCaptureStatus,
  markAllActivityRead,
  mergeTranscriptAudio,
  exportAllTranscriptDays,
  exportTranscriptDay,
  seedBrowserFixtures,
  openDictionaryFile,
  reloadDictionaryFile,
  verifyModel,
} from "./tauri-client";

describe("audio merge browser fallback", () => {
  it("emits the same staged progress contract without writing a file", async () => {
    const progress: string[] = [];
    const result = await mergeTranscriptAudio(
      [
        {
          transcript_path: "/tmp/one.txt",
          audio_path: "/tmp/one.m4a",
          recorded_at: "2026-08-04T09:00:00+09:00",
          text: "One",
        },
        {
          transcript_path: "/tmp/two.txt",
          audio_path: "/tmp/two.wav",
          recorded_at: "2026-08-04T10:00:00+09:00",
          text: "Two",
        },
      ],
      (event) => progress.push(`${event.stage}:${event.percent}`),
    );

    expect(progress).toEqual([
      "preparing:0",
      "combining:85",
      "encoding:90",
      "saved:100",
    ]);
    expect(result).toEqual({
      operation_id: "merge-0-browser",
      destination_path: "/tmp/WakeNote-merged-20260804-090000-to-100000.m4a",
      input_count: 2,
    });
  });
});

describe("microphone input volume browser fallback", () => {
  it("clamps and updates only the requested system input", async () => {
    const before = await loadSnapshot();
    const unchanged = before.microphone_input_levels.filter(
      (level) => level.device_id !== "default",
    );

    const updated = await setMicrophoneInputVolume("default", 129.6);

    expect(updated.microphone_input_levels).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          device_id: "default",
          volume_percent: 100,
        }),
      ]),
    );
    expect(
      updated.microphone_input_levels.filter(
        (level) => level.device_id !== "default",
      ),
    ).toEqual(unchanged);
  });
});

describe("dictation cancellation browser fallback", () => {
  it("is safe and idempotent outside Tauri", async () => {
    await expect(cancelDictation()).resolves.toEqual({
      state: "idle",
      error: null,
    });
    await expect(loadDictationState()).resolves.toEqual({
      state: "idle",
      error: null,
    });
  });
});

function browserCaptureNumber(audioPath: string | undefined) {
  const match = audioPath?.match(/browser-capture-(\d+)\./);
  return match ? Number(match[1]) : null;
}

describe("dictionary file browser fallback", () => {
  it("keeps open and reload actions browser-safe", async () => {
    await expect(openDictionaryFile()).resolves.toMatchObject({
      dictionary_file_status: { in_sync: true },
    });
    await expect(reloadDictionaryFile()).resolves.toMatchObject({
      dictionary_file_status: { in_sync: true },
    });
  });
});

describe("tauri live capture client", () => {
  it("returns browser-safe snapshots for live capture actions outside Tauri", async () => {
    const expected = mockSnapshot();

    const started = await startLiveCapture();
    expect(started.status).toMatchObject({
      live_input_active: true,
      tray_state: "listening",
    });

    const transcriptionOnly = await saveSettingsPatch({
      recording_enabled: false,
    });
    expect(transcriptionOnly.status).toMatchObject({
      live_input_active: false,
      tray_state: "idle",
    });

    await saveSettingsPatch({ recording_enabled: true });
    await expect(stopLiveCapture()).resolves.toEqual(expected);
    await expect(processNextTranscription()).resolves.toEqual(expected);
    await expect(chooseSaveRoot()).resolves.toEqual(expected);
    await expect(revealSaveFolder()).resolves.toEqual(expected);
  });

  it("marks browser fallback save root patches confirmed only when non-empty", async () => {
    const confirmed = await saveSettingsPatch({
      save_root: "/tmp/confirmed-wakenote",
    });
    expect(confirmed.settings.save_root).toBe("/tmp/confirmed-wakenote");
    expect(confirmed.settings.save_root_confirmed).toBe(true);

    const blank = await saveSettingsPatch({ save_root: "   " });
    expect(blank.settings.save_root).toBe("   ");
    expect(blank.settings.save_root_confirmed).toBe(false);

    await saveSettingsPatch({ save_root: "/tmp/confirmed-wakenote" });
  });

  it("clamps subtitle maximum width without synthesizing a minimum width", async () => {
    await saveSettingsPatch({
      subtitle_max_width_px: 720,
      subtitle_min_height_px: 58,
      subtitle_max_height_px: 1_000,
    });

    const cappedMaximum = await saveSettingsPatch({
      subtitle_max_width_px: 2_000,
    });
    expect(cappedMaximum.settings.subtitle_max_width_px).toBe(1_600);
    expect(cappedMaximum.settings).not.toHaveProperty("subtitle_min_width_px");

    const loweredMaximum = await saveSettingsPatch({
      subtitle_max_height_px: 40,
    });
    expect(loweredMaximum.settings.subtitle_min_height_px).toBe(40);
    expect(loweredMaximum.settings.subtitle_max_height_px).toBe(40);
  });

  it("validates toggle hotkeys, collisions, and clearing without changing the hold shortcut", async () => {
    await saveSettingsPatch({
      dictation_enabled: true,
      dictation_shortcut: "alt+space",
    });
    const saved = await saveSettingsPatch({
      dictation_toggle_shortcut: " Shift + Command + D ",
    });
    expect(saved.settings.dictation_toggle_shortcut).toBe("shift+cmd+d");
    await expect(
      saveSettingsPatch({ dictation_toggle_shortcut: "alt+space" }),
    ).rejects.toThrow("overlaps");
    await expect(
      saveSettingsPatch({ dictation_toggle_shortcut: "leftalt" }),
    ).rejects.toThrow("overlaps");
    const unchanged = await saveSettingsPatch({});
    expect(unchanged.settings.dictation_toggle_shortcut).toBe("shift+cmd+d");
    const cleared = await saveSettingsPatch({
      dictation_toggle_shortcut: "  ",
    });
    expect(cleared.settings.dictation_toggle_shortcut).toBe("");
    expect(cleared.settings.dictation_shortcut).toBe("alt+space");
    await saveSettingsPatch({ dictation_enabled: false });
  });

  it("accepts an Enhanced Prompt shortcut that adds a main key to the hold shortcut", async () => {
    await saveSettingsPatch({
      dictation_enabled: true,
      dictation_shortcut: "ctrl+shift",
      dictation_toggle_shortcut: "",
      enhance_prompt_shortcut: "ctrl+shift+space",
    });
    const saved = await saveSettingsPatch({ enhance_prompt_enabled: true });
    expect(saved.settings.enhance_prompt_enabled).toBe(true);
    await expect(
      saveSettingsPatch({ enhance_prompt_shortcut: "ctrl+alt+shift+space" }),
    ).rejects.toThrow(
      "Enhanced Prompt shortcut overlaps Hold-to-dictate shortcut",
    );
    await expect(
      saveSettingsPatch({ dictation_shortcut: "leftctrl" }),
    ).rejects.toThrow(
      "Enhanced Prompt shortcut overlaps Hold-to-dictate shortcut",
    );
    await saveSettingsPatch({
      dictation_enabled: false,
      enhance_prompt_enabled: false,
      enhance_prompt_shortcut: "ctrl+alt+space",
    });
  });

  it("validates browser fallback dictation shortcut patches like the backend", async () => {
    const normalized = await saveSettingsPatch({
      dictation_shortcut: " Command + Alt + D ",
    });
    expect(normalized.settings.dictation_shortcut).toBe("alt+cmd+d");

    await expect(
      saveSettingsPatch({ dictation_shortcut: "   " }),
    ).rejects.toThrow("cannot be empty");
    const singleKey = await saveSettingsPatch({ dictation_shortcut: "space" });
    expect(singleKey.settings.dictation_shortcut).toBe("space");
    const physicalModifier = await saveSettingsPatch({
      dictation_shortcut: "LeftControl",
    });
    expect(physicalModifier.settings.dictation_shortcut).toBe("leftctrl");

    const unchanged = await loadSnapshot();
    expect(unchanged.settings.dictation_shortcut).toBe("leftctrl");

    const canonical = await saveSettingsPatch({
      dictation_shortcut: "  Ctrl+Alt+D  ",
    });
    expect(canonical.settings.dictation_shortcut).toBe("ctrl+alt+d");

    const enabled = await saveSettingsPatch({
      dictation_enabled: true,
      dictation_language: "en",
    });
    expect(enabled.settings.dictation_enabled).toBe(true);
    expect(enabled.settings.dictation_language).toBe("en");
    await saveSettingsPatch({
      dictation_enabled: false,
      dictation_language: "auto",
    });
  });

  it("tracks browser fallback OpenAI and Soniox key state without retaining blank values", async () => {
    const cases = [
      {
        flag: "openai_key_configured",
        save: saveOpenAiApiKey,
        remove: deleteOpenAiApiKey,
        apiKey: " sk-openai-browser ",
        blankError: "OpenAI API key cannot be blank",
      },
      {
        flag: "soniox_key_configured",
        save: saveSonioxApiKey,
        remove: deleteSonioxApiKey,
        apiKey: " soniox-browser ",
        blankError: "Soniox API key cannot be blank",
      },
    ] as const;

    for (const { flag, save, remove, apiKey, blankError } of cases) {
      await remove();
      expect((await loadSnapshot())[flag], `${flag} after delete`).toBe(false);

      await expect(save("   "), `${flag} blank save`).rejects.toThrow(
        blankError,
      );
      const saved = await save(apiKey);
      expect(saved[flag], `${flag} after save`).toBe(true);

      await remove();
      expect((await loadSnapshot())[flag], `${flag} after second delete`).toBe(
        false,
      );
    }
  });

  it("validates the endpoint and drops its key on a server change in the browser fallback", async () => {
    await deleteCustomEndpoint();
    const save = (baseUrl: string, apiKey = "", model = "whisper-1") =>
      saveCustomEndpoint({ baseUrl, model, apiKey });

    for (const baseUrl of ["  ", "api.example.com", "ftp://example.com"]) {
      await expect(save(baseUrl), baseUrl).rejects.toThrow("Base URL");
    }
    await expect(save("https://api.example.com", "", " ")).rejects.toThrow(
      "Model",
    );
    expect((await loadSnapshot()).custom_endpoint).toBeNull();

    const saved = await save(" https://api.example.com/v1/ ", "secret");
    expect(saved.custom_endpoint).toEqual({
      base_url: "https://api.example.com/v1",
      model: "whisper-1",
      api_key_configured: true,
    });
    const sameServer = await save("https://api.example.com/v2");
    expect(sameServer.custom_endpoint?.api_key_configured).toBe(true);
    const otherServer = await save("https://other.example.com/v1");
    expect(otherServer.custom_endpoint?.api_key_configured).toBe(false);

    expect((await deleteCustomEndpoint()).custom_endpoint).toBeNull();
  });

  it("routes each browser report kind to its own provider, including retry", async () => {
    vi.useFakeTimers();
    await deleteOpenRouterApiKey();
    await saveSettingsPatch({ summary_provider: "custom" });
    const request = (kind: "summary" | "detailed_report") => ({
      kind,
      transcripts: [
        {
          transcript_path: "/tmp/source.txt",
          audio_path: null,
          recorded_at: "2026-07-18T09:00:00+09:00",
          text: "source",
          source: "microphone" as const,
          source_label: null,
        },
      ],
    });

    await expect(startLlmReport(request("summary"))).rejects.toThrow(
      "chat server is not configured",
    );
    for (const baseUrl of [
      "https://user:pass@chat.example.com/v1",
      "https://chat.example.com/v1?key=private",
      "https://chat.example.com/v1#fragment",
    ]) {
      await expect(
        saveChatEndpoint({ baseUrl, model: "chat-model", apiKey: "" }),
      ).rejects.toThrow("Base URL");
    }
    const saved = await saveChatEndpoint({
      baseUrl: "https://chat.example.com/v1/chat/completions",
      model: "chat-model",
      apiKey: "chat-secret",
    });
    expect(saved.chat_endpoint).toEqual({
      base_url: "https://chat.example.com/v1",
      model: "chat-model",
      api_key_configured: true,
    });
    expect(saved.custom_endpoint).toBeNull();
    expect(JSON.stringify(saved)).not.toContain("chat-secret");

    const started = await startLlmReport(request("summary"));
    expect(started.model).toBe("chat-model");
    await vi.runAllTimersAsync();
    await expect(startLlmReport(request("detailed_report"))).rejects.toThrow(
      "OpenRouter API key is not configured",
    );

    await deleteChatEndpoint();
    await expect(retryLlmReport(started.run_id)).rejects.toThrow(
      "chat server is not configured",
    );
    await saveSettingsPatch({ summary_provider: "openrouter" });
    await saveOpenRouterApiKey("sk-or-browser");
    const retried = await retryLlmReport(started.run_id);
    expect(retried.model).toBe("deepseek/deepseek-v4.1-flash-1214");
    await vi.runAllTimersAsync();
    vi.useRealTimers();
  });

  it("tracks browser fallback OpenRouter key state and completed durable runs", async () => {
    vi.useFakeTimers();
    await deleteOpenRouterApiKey();
    const missing = await loadSnapshot();
    expect(missing.openrouter_key_configured).toBe(false);

    await expect(
      startLlmReport({
        kind: "summary",
        transcripts: [
          {
            transcript_path: "/tmp/WakeNote/20260713/100000.txt",
            audio_path: null,
            recorded_at: "2026-07-13T10:00:00+09:00",
            text: "browser summary source",
            source: "microphone",
            source_label: null,
          },
        ],
      }),
    ).rejects.toThrow("OpenRouter API key is not configured");

    const saved = await saveOpenRouterApiKey(" sk-or-browser ");
    expect(saved.openrouter_key_configured).toBe(true);

    const started = await startLlmReport({
      kind: "summary",
      transcripts: [
        {
          transcript_path: "/tmp/WakeNote/20260713/100000.txt",
          audio_path: null,
          recorded_at: "2026-07-13T10:00:00+09:00",
          text: "browser summary source",
          source: "microphone",
          source_label: null,
        },
      ],
    });
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    const completed = (await listLlmReportRuns()).find(
      (run) => run.run_id === started.run_id,
    );
    expect(completed).toMatchObject({
      status: "completed",
      model: "deepseek/deepseek-v4.1-flash-1214",
      success_criteria_met: true,
    });
    expect(completed?.report_path).toContain("/reports/");
    expect(completed?.usage?.total_tokens).toBeGreaterThan(0);
    const history = await listLlmReportHistory();
    expect(history[0].report_id).toBe(completed?.report_id);
    const detail = await loadLlmReportHistoryDetail(completed?.report_id ?? "");
    expect(detail.content).toContain("# Summary");
  });

  it("cancels browser report work without publishing history and retries it", async () => {
    vi.useFakeTimers();
    await saveOpenRouterApiKey("sk-or-browser");
    const historyBefore = await listLlmReportHistory();
    const statuses: string[] = [];
    const unsubscribe = await subscribeLlmReportRuns((run) => {
      statuses.push(run.status);
    });
    const request = {
      kind: "summary" as const,
      transcripts: [
        {
          transcript_path: "/tmp/source.txt",
          audio_path: null,
          recorded_at: "2026-07-18T09:00:00+09:00",
          text: "source",
          source: "microphone" as const,
          source_label: null,
        },
      ],
    };

    const first = await startLlmReport(request);
    expect(first.status).toBe("running");
    await vi.advanceTimersByTimeAsync(20);
    const stopping = await cancelLlmReport(first.run_id);
    expect(stopping.status).toBe("stopping");
    await vi.runAllTimersAsync();

    const cancelled = (await listLlmReportRuns()).find(
      (run) => run.run_id === first.run_id,
    );
    expect(cancelled?.status).toBe("cancelled");
    expect(await listLlmReportHistory()).toHaveLength(historyBefore.length);

    const retry = await retryLlmReport(first.run_id);
    expect(retry.parent_run_id).toBe(first.run_id);
    expect(retry.run_id).not.toBe(first.run_id);
    await cancelLlmReport(retry.run_id);
    await vi.runAllTimersAsync();
    unsubscribe();
    vi.useRealTimers();

    expect(statuses).toContain("running");
    expect(statuses).toContain("stopping");
    expect(statuses).toContain("cancelled");
  });

  it("lets browser reports wait in line", async () => {
    vi.useFakeTimers();
    await saveOpenRouterApiKey("sk-or-browser");
    const ask = (meeting?: { id: string; title: string }) =>
      startLlmReport({
        kind: "summary",
        meeting,
        transcripts: [
          {
            transcript_path: "",
            audio_path: null,
            recorded_at: "2026-07-18T09:00:00+09:00",
            text: "source",
            source: "system",
            source_label: null,
          },
        ],
      });
    const order: string[] = [];
    const unsubscribe = await subscribeLlmReportRuns(({ run_id, status }) => {
      const event = `${run_id} ${status}`;
      if (order.at(-1) !== event) order.push(event);
    });
    const [first, second, gone, third] = [
      await ask(),
      await ask(),
      await ask({ id: "gone", title: "Gone" }),
      await ask(),
    ];
    expect([first, second, gone, third].map(({ status }) => status)).toEqual([
      "running",
      "queued",
      "queued",
      "queued",
    ]);
    order.length = 0;

    expect((await cancelLlmReport(second.run_id)).status).toBe("cancelled");
    await cancelLlmReport(first.run_id);
    await vi.runAllTimersAsync();
    unsubscribe();
    vi.useRealTimers();

    expect(order).toEqual([
      `${second.run_id} cancelled`,
      `${first.run_id} stopping`,
      `${first.run_id} cancelled`,
      `${gone.run_id} failed`,
      `${third.run_id} running`,
      `${third.run_id} completed`,
    ]);
  });

  it("simulates live browser fallback level snapshots while input is active", async () => {
    await startLiveCapture();

    const live = await loadSnapshot();

    expect(live.status.live_input_active).toBe(true);
    expect(live.status.level.current_dbfs).toBeGreaterThan(-120);
    expect(live.status.level.current_dbfs).toBeLessThanOrEqual(0);
    expect(live.status.level.noise_floor_dbfs).toBeLessThan(
      live.status.level.suggested_threshold_dbfs,
    );

    const stopped = await stopLiveCapture();

    expect(stopped.status.live_input_active).toBe(false);
    expect(stopped.status.level).toEqual(defaultLevelSnapshot());
  });

  it("reports recording state when simulated browser input crosses threshold", async () => {
    await saveSettingsPatch({
      threshold_dbfs: -90,
      transcription_enabled: false,
    });

    const started = await startLiveCapture();

    expect(started.status.tray_state).toBe("recording");

    await stopLiveCapture();
    await saveSettingsPatch({
      threshold_dbfs: -45,
      transcription_enabled: true,
    });
  });

  it("does not process browser fallback queue work while the selected model is unavailable", async () => {
    const before = await enqueueAudioFiles([
      "/tmp/imported/missing-selected-model.wav",
    ]);
    const pendingId = before.queue.jobs.find(
      (job) => job.audio_path === "/tmp/imported/missing-selected-model.wav",
    )?.id;
    expect(pendingId).toBeTypeOf("number");
    // A model whose files are being checked cannot transcribe.
    await verifyModel(before.settings.selected_model);

    const processed = await processNextTranscription();

    expect(
      processed.queue.jobs.find((job) => job.id === pendingId),
    ).toMatchObject({
      status: "pending",
      error: null,
    });

    await skipJob(pendingId ?? -1);
    await loadSnapshot();
  });

  it("does not process browser fallback queue work while the queued model is unavailable", async () => {
    const current = await loadSnapshot();
    for (const job of current.queue.jobs.filter(
      (candidate) => candidate.status === "pending",
    )) {
      await skipJob(job.id);
    }

    await downloadModel("whisper-medium");
    await loadSnapshot();
    await saveSettingsPatch({ selected_model: "whisper-medium" });
    const queued = await enqueueAudioFiles([
      "/tmp/imported/missing-queued-model.wav",
    ]);
    const pendingId = queued.queue.jobs.find(
      (job) => job.audio_path === "/tmp/imported/missing-queued-model.wav",
    )?.id;
    expect(pendingId).toBeTypeOf("number");

    await downloadModel("whisper-small");
    await loadSnapshot();
    await saveSettingsPatch({ selected_model: "whisper-small" });
    await deleteModel("whisper-medium");

    const processed = await processNextTranscription();

    expect(
      processed.queue.jobs.find((job) => job.id === pendingId),
    ).toMatchObject({
      model_id: "whisper-medium",
      status: "pending",
      error: null,
    });

    await skipJob(pendingId ?? -1);
    await downloadModel("whisper-medium");
    await loadSnapshot();
    await saveSettingsPatch({ selected_model: "whisper-medium" });
    await deleteModel("whisper-small");
  });

  it("cancels an active browser fallback model download", async () => {
    const current = await loadSnapshot();
    const targetModelId =
      current.settings.selected_model === "whisper-small"
        ? "whisper-medium"
        : "whisper-small";
    await deleteModel(targetModelId);
    const downloading = await downloadModel(targetModelId);
    expect(
      downloading.models.find((model) => model.id === targetModelId),
    ).toMatchObject({
      status: "downloading",
      download_progress: 0,
      download_error: null,
    });

    const cancelled = await cancelModelDownload(targetModelId);

    expect(
      cancelled.models.find((model) => model.id === targetModelId),
    ).toMatchObject({
      status: "error",
      download_progress: 0,
      download_error: "cancelled by user",
    });
  });

  it("does not create cancelled errors for inactive browser fallback model downloads", async () => {
    await deleteModel("whisper-small");

    const cancelled = await cancelModelDownload("whisper-small");

    expect(
      cancelled.models.find((model) => model.id === "whisper-small"),
    ).toMatchObject({
      status: "missing",
      download_progress: null,
      download_error: null,
    });
  });

  it("settles browser fallback model downloads during snapshot polling without restarting them", async () => {
    await deleteModel("whisper-small");

    const downloading = await downloadModel("whisper-small");
    expect(
      downloading.models.find((model) => model.id === "whisper-small"),
    ).toMatchObject({
      status: "downloading",
      download_progress: 0,
      download_error: null,
    });

    const settled = await loadSnapshot();

    expect(
      settled.models.find((model) => model.id === "whisper-small"),
    ).toMatchObject({
      status: "ready",
      download_progress: 100,
      download_error: null,
    });

    const repeated = await downloadModel("whisper-small");

    expect(
      repeated.models.find((model) => model.id === "whisper-small"),
    ).toMatchObject({
      status: "ready",
      download_progress: 100,
      download_error: null,
    });
  });

  it("does not delete or verify active browser fallback model downloads", async () => {
    await deleteModel("whisper-small");
    const downloading = await downloadModel("whisper-small");
    expect(
      downloading.models.find((model) => model.id === "whisper-small"),
    ).toMatchObject({
      status: "downloading",
      download_progress: 0,
      download_error: null,
    });

    const guardedActions = [
      { label: "deleteModel", run: deleteModel },
      { label: "verifyModel", run: verifyModel },
    ];

    for (const { label, run } of guardedActions) {
      const unchanged = await run("whisper-small");

      expect(
        unchanged.models.find((model) => model.id === "whisper-small"),
        label,
      ).toMatchObject({
        status: "downloading",
        download_progress: 0,
        download_error: null,
      });
    }
  });

  it("settles browser fallback verification during snapshot polling", async () => {
    await downloadModel("whisper-small");
    await loadSnapshot();
    await saveSettingsPatch({ selected_model: "whisper-small" });
    await deleteModel("whisper-medium");

    const verifying = await verifyModel("whisper-medium");
    expect(
      verifying.models.find((model) => model.id === "whisper-medium"),
    ).toMatchObject({
      status: "verifying",
      download_error: null,
    });

    const settled = await loadSnapshot();

    expect(
      settled.models.find((model) => model.id === "whisper-medium"),
    ).toMatchObject({
      status: "missing",
      download_progress: null,
      download_error: null,
    });
  });

  it("ignores browser fallback selected model patches for unusable models", async () => {
    await deleteModel("whisper-small");
    await downloadModel("whisper-small");
    await loadSnapshot();
    const selectedTiny = await saveSettingsPatch({
      selected_model: "whisper-small",
    });
    expect(selectedTiny.settings.selected_model).toBe("whisper-small");

    await deleteModel("whisper-medium");
    const blocked = await saveSettingsPatch({
      selected_model: "whisper-medium",
    });

    expect(blocked.settings.selected_model).toBe("whisper-small");
    expect(blocked.status.active_model).toBe("whisper-small");

    await downloadModel("whisper-medium");
    await loadSnapshot();
    const selectedMedium = await saveSettingsPatch({
      selected_model: "whisper-medium",
    });

    expect(selectedMedium.settings.selected_model).toBe("whisper-medium");
    expect(selectedMedium.status.active_model).toBe("whisper-medium");
  });

  it("does not delete the active browser fallback model", async () => {
    await deleteModel("whisper-small");
    await downloadModel("whisper-small");
    await loadSnapshot();
    await saveSettingsPatch({ selected_model: "whisper-small" });

    const deleted = await deleteModel("whisper-small");

    expect(deleted.settings.selected_model).toBe("whisper-small");
    expect(deleted.status.active_model).toBe("whisper-small");
    expect(
      deleted.models.find((model) => model.id === "whisper-small"),
    ).toMatchObject({
      status: "ready",
      download_progress: 100,
      download_error: null,
    });
  });

  it("queues manually selected audio files outside Tauri", async () => {
    const before = await loadSnapshot();
    const snapshot = await enqueueAudioFiles([
      "/tmp/imported/meeting.wav",
      "/tmp/imported/call.m4a",
    ]);
    const audioPaths = snapshot.queue.jobs.map((job) => job.audio_path);

    expect(snapshot.queue.pending_count).toBe(before.queue.pending_count + 2);
    expect(audioPaths).toContain("/tmp/imported/meeting.wav");
    expect(audioPaths).toContain("/tmp/imported/call.m4a");
    expect(
      snapshot.queue.jobs
        .filter((job) =>
          ["/tmp/imported/meeting.wav", "/tmp/imported/call.m4a"].includes(
            job.audio_path,
          ),
        )
        .every((job) => job.model_id === snapshot.settings.selected_model),
    ).toBe(true);
  });

  it("does not duplicate manually imported browser fallback audio files", async () => {
    const audioPath = "/tmp/imported/duplicate-import.wav";

    await enqueueAudioFiles([audioPath]);
    const snapshot = await enqueueAudioFiles([audioPath]);

    expect(
      snapshot.queue.jobs.filter((job) => job.audio_path === audioPath),
    ).toHaveLength(1);
  });

  it("requeues completed browser fallback audio for regeneration", async () => {
    const audioPath = "/tmp/imported/regenerate.wav";
    await enqueueAudioFiles([audioPath]);
    await processNextTranscription();

    const snapshot = await regenerateTranscript(audioPath);

    expect(
      snapshot.queue.jobs.find((job) => job.audio_path === audioPath),
    ).toMatchObject({
      status: "pending",
      error: null,
    });
  });

  it("requeues browser fallback regeneration with an explicit model", async () => {
    await downloadModel("whisper-small");
    await loadSnapshot();
    await saveSettingsPatch({ selected_model: "whisper-medium" });
    const audioPath = "/tmp/imported/regenerate-with-tiny.wav";
    await enqueueAudioFiles([audioPath]);

    const snapshot = await regenerateTranscript(audioPath, "whisper-small");

    expect(
      snapshot.queue.jobs.find((job) => job.audio_path === audioPath),
    ).toMatchObject({
      model_id: "whisper-small",
      status: "pending",
      error: null,
    });
  });

  it("no-ops browser fallback transcript folder opening", async () => {
    const snapshot = await openTranscriptFolder(
      "/tmp/imported/regenerate-with-tiny.wav",
    );

    expect(snapshot).toEqual(await loadSnapshot());
  });

  it("ignores non-audio browser fallback imports", async () => {
    const before = await loadSnapshot();
    const snapshot = await enqueueAudioFiles([
      "/tmp/imported/not-audio.txt",
      "/tmp/imported/folder",
      "/tmp/imported/voice.WAV",
    ]);

    expect(snapshot.queue.pending_count).toBe(before.queue.pending_count + 1);
    expect(snapshot.queue.jobs.map((job) => job.audio_path)).toContain(
      "/tmp/imported/voice.WAV",
    );
    expect(snapshot.queue.jobs.map((job) => job.audio_path)).not.toContain(
      "/tmp/imported/not-audio.txt",
    );
    expect(snapshot.queue.jobs.map((job) => job.audio_path)).not.toContain(
      "/tmp/imported/folder",
    );
  });

  it("does not duplicate browser fallback backlog audio files", async () => {
    const saveRoot = "/tmp/browser-backlog-dedupe";
    const audioPath = `${saveRoot}/20260506/230709.m4a`;

    await enqueueBacklog(saveRoot);
    const snapshot = await enqueueBacklog(saveRoot);

    expect(
      snapshot.queue.jobs.filter((job) => job.audio_path === audioPath),
    ).toHaveLength(1);
  });

  it("processes the next queued browser fallback transcription", async () => {
    const before = await enqueueAudioFiles(["/tmp/imported/fallback.wav"]);
    const pendingBefore = before.queue.pending_count;
    const firstPendingId = before.queue.jobs.find(
      (job) => job.status === "pending",
    )?.id;

    const processed = await processNextTranscription();

    expect(processed.queue.pending_count).toBe(pendingBefore - 1);
    expect(processed.queue.running_count).toBe(0);
    expect(
      processed.queue.jobs.find((job) => job.id === firstPendingId),
    ).toMatchObject({
      status: "completed",
      error: null,
    });
  });

  it("does not process browser fallback queue work while another job is running", async () => {
    await downloadModel("whisper-medium");
    await loadSnapshot();
    await saveSettingsPatch({
      selected_model: "whisper-medium",
      transcription_enabled: true,
      pause_all: false,
    });
    const current = await loadSnapshot();
    for (const job of current.queue.jobs.filter(
      (candidate) => candidate.status === "pending",
    )) {
      await skipJob(job.id);
    }

    const queued = await enqueueAudioFiles([
      "/tmp/imported/single-flight-running.wav",
      "/tmp/imported/single-flight-pending.wav",
    ]);
    const runningJob = queued.queue.jobs.find(
      (candidate) =>
        candidate.audio_path === "/tmp/imported/single-flight-running.wav",
    );
    const pendingJob = queued.queue.jobs.find(
      (candidate) =>
        candidate.audio_path === "/tmp/imported/single-flight-pending.wav",
    );
    expect(runningJob?.id).toBeTypeOf("number");
    expect(pendingJob?.id).toBeTypeOf("number");
    if (runningJob) {
      runningJob.status = "running";
      queued.queue.pending_count -= 1;
      queued.queue.running_count += 1;
    }

    const processed = await processNextTranscription();

    expect(
      processed.queue.jobs.find((candidate) => candidate.id === runningJob?.id),
    ).toMatchObject({
      status: "running",
      error: null,
    });
    expect(
      processed.queue.jobs.find((candidate) => candidate.id === pendingJob?.id),
    ).toMatchObject({
      status: "pending",
      error: null,
    });

    await cancelCurrentTranscription();
    await skipJob(runningJob?.id ?? -1);
    await skipJob(pendingJob?.id ?? -1);
  });

  it("cancels a running browser fallback transcription job from every cancel entry point", async () => {
    const cases = [
      {
        audioPath: "/tmp/imported/cancel-running.wav",
        label: "cancelCurrentTranscription",
        cancel: () => cancelCurrentTranscription(),
      },
      {
        audioPath: "/tmp/imported/cancel-exact-running.wav",
        label: "cancelActivityJob",
        cancel: (id: number) => cancelActivityJob(id),
      },
    ];

    for (const { audioPath, label, cancel } of cases) {
      await loadSnapshot();
      const before = await enqueueAudioFiles([audioPath]);
      const job = before.queue.jobs.find(
        (candidate) => candidate.audio_path === audioPath,
      );
      expect(job?.id, label).toBeTypeOf("number");
      if (job) {
        job.status = "running";
        before.queue.pending_count -= 1;
        before.queue.running_count += 1;
      }

      const cancelled = await cancel(job?.id ?? -1);

      expect(cancelled.queue.running_count, label).toBe(0);
      expect(
        cancelled.queue.jobs.find((candidate) => candidate.id === job?.id),
        label,
      ).toMatchObject({
        status: "cancelled",
        error: "cancelled by user",
      });
    }
  });

  it("skips pending and failed browser fallback jobs and clears stale error and read state", async () => {
    const cases = [
      { audioPath: "/tmp/imported/skip-me.wav", seed: null },
      {
        audioPath: "/tmp/imported/skip-failed.wav",
        seed: { status: "failed", error: "mock failure", is_read: true },
      },
    ] as const;

    for (const { audioPath, seed } of cases) {
      const before = await enqueueAudioFiles([audioPath]);
      const pendingBefore = before.queue.pending_count;
      const job = before.queue.jobs.find(
        (candidate) => candidate.audio_path === audioPath,
      );
      expect(job?.id, audioPath).toBeTypeOf("number");
      if (job && seed) {
        job.status = seed.status;
        job.error = seed.error;
        job.is_read = seed.is_read;
      }

      const skipped = await skipJob(job?.id ?? -1);

      if (!seed) {
        expect(skipped.queue.pending_count, audioPath).toBe(pendingBefore - 1);
      }
      expect(
        skipped.queue.jobs.find((candidate) => candidate.id === job?.id),
        audioPath,
      ).toMatchObject({
        status: "skipped",
        error: null,
        is_read: false,
      });
    }
  });

  it("reruns failed, completed and skipped browser fallback queue jobs", async () => {
    for (const status of ["failed", "completed", "skipped"] as const) {
      const before = await enqueueAudioFiles([
        `/tmp/imported/rerun-${status}.wav`,
      ]);
      const job = before.queue.jobs.find(
        (candidate) =>
          candidate.audio_path === `/tmp/imported/rerun-${status}.wav`,
      );
      expect(job?.id, status).toBeTypeOf("number");
      if (job) {
        job.status = status;
        if (status === "failed") {
          job.error = "mock failure";
        }
        job.issue =
          status === "skipped"
            ? {
                severity: "warning",
                code: "skipped",
                message: "Skipped by user",
                occurred_at: "2026-08-07T12:00:00.000Z",
              }
            : null;
        job.is_read = true;
      }

      const rerun = await retryJob(job?.id ?? -1);

      expect(
        rerun.queue.jobs.find((candidate) => candidate.id === job?.id),
        status,
      ).toMatchObject({
        status: "pending",
        error: null,
        issue: null,
        is_read: false,
      });
    }
  });

  it("reprocesses only selected browser fallback issue jobs with each reprocessing model", async () => {
    for (const modelId of [
      "whisper-small",
      "soniox-realtime-v5",
      "openai-gpt-live-transcribe",
    ]) {
      await downloadModel("whisper-small");
      await loadSnapshot();
      const before = await enqueueAudioFiles([
        "/tmp/imported/reprocess-selected.wav",
        "/tmp/imported/reprocess-unselected.wav",
      ]);
      const selected = before.queue.jobs.find(
        (job) => job.audio_path === "/tmp/imported/reprocess-selected.wav",
      );
      const unselected = before.queue.jobs.find(
        (job) => job.audio_path === "/tmp/imported/reprocess-unselected.wav",
      );
      expect(selected?.id, modelId).toBeTypeOf("number");
      expect(unselected?.id, modelId).toBeTypeOf("number");
      if (selected) {
        selected.status = "failed";
        selected.error = "mock failure";
        selected.is_read = true;
      }
      if (unselected) {
        unselected.status = "skipped";
        unselected.is_read = true;
      }

      const snapshot = await reprocessJobs([selected?.id ?? -1], modelId);

      expect(
        snapshot.queue.jobs.find((job) => job.id === selected?.id),
        `${modelId} selected job`,
      ).toMatchObject({
        model_id: modelId,
        status: "pending",
        error: null,
        is_read: false,
        replay_recorded_audio: true,
      });
      expect(
        snapshot.queue.jobs.find((job) => job.id === unselected?.id),
        `${modelId} unselected job`,
      ).toMatchObject({
        status: "skipped",
        is_read: true,
      });
    }
  });

  it("reprocesses warning and clean completed jobs", async () => {
    await downloadModel("whisper-small");
    const before = await enqueueAudioFiles([
      "/tmp/imported/reprocess-warning.wav",
      "/tmp/imported/reprocess-clean.wav",
    ]);
    const warningJob = before.queue.jobs.find(
      (job) => job.audio_path === "/tmp/imported/reprocess-warning.wav",
    );
    const cleanJob = before.queue.jobs.find(
      (job) => job.audio_path === "/tmp/imported/reprocess-clean.wav",
    );
    if (warningJob) {
      warningJob.status = "completed";
      warningJob.issue = {
        severity: "warning",
        code: "transcript_artifact",
        message: "Transcript may contain an artifact",
        occurred_at: "2026-08-04T12:00:00.000Z",
      };
    }
    if (cleanJob) {
      cleanJob.status = "completed";
    }

    const reprocessed = await reprocessJobs(
      [warningJob?.id ?? -1, cleanJob?.id ?? -1],
      "whisper-small",
    );
    expect(
      reprocessed.queue.jobs.find((job) => job.id === warningJob?.id),
    ).toMatchObject({ status: "pending", issue: null, is_read: false });

    expect(
      reprocessed.queue.jobs.find((job) => job.id === cleanJob?.id),
    ).toMatchObject({ status: "pending", issue: null, is_read: false });
  });

  it("removes selected browser Activity jobs through the Trash outcome contract", async () => {
    const before = await enqueueAudioFiles([
      "/tmp/imported/trash-selected.wav",
      "/tmp/imported/trash-unselected.wav",
    ]);
    const selected = before.queue.jobs.find(
      (job) => job.audio_path === "/tmp/imported/trash-selected.wav",
    );
    const unselected = before.queue.jobs.find(
      (job) => job.audio_path === "/tmp/imported/trash-unselected.wav",
    );

    const outcome = await trashActivityJobs([selected?.id ?? -1]);

    expect(outcome.removed_ids).toEqual([selected?.id]);
    expect(outcome.trashed_ids).toEqual([selected?.id]);
    expect(outcome.failures).toEqual([]);
    expect(
      outcome.snapshot.queue.jobs.some((job) => job.id === selected?.id),
    ).toBe(false);
    expect(
      outcome.snapshot.queue.jobs.some((job) => job.id === unselected?.id),
    ).toBe(true);
  });

  it("requires a Transcript selection before browser Trash mutation", async () => {
    await expect(trashTranscripts([])).rejects.toThrow(
      "Select at least one Transcript item",
    );
  });

  it("queues one simulated browser capture chunk after threshold activation", async () => {
    await saveSettingsPatch({
      threshold_dbfs: -90,
      transcription_enabled: true,
    });
    const before = await startLiveCapture();
    const pendingBefore = before.queue.pending_count;

    const captured = await loadSnapshot();

    expect(captured.status.tray_state).toBe("recording");
    expect(captured.queue.pending_count).toBe(pendingBefore + 1);

    const captureJob = captured.queue.jobs.at(-1);
    expect(captureJob).toMatchObject({
      model_id: captured.settings.selected_model,
      status: "pending",
      error: null,
    });
    expect(captureJob?.audio_path).toContain(captured.settings.save_root);
    expect(
      captureJob?.audio_path.endsWith(`.${captured.settings.audio_format}`),
    ).toBe(true);

    const repeated = await loadSnapshot();

    expect(repeated.queue.pending_count).toBe(captured.queue.pending_count);
    expect(
      repeated.queue.jobs.filter(
        (job) => job.audio_path === captureJob?.audio_path,
      ),
    ).toHaveLength(1);
  });

  it("does not duplicate browser capture sessions while input is already active", async () => {
    await stopLiveCapture();
    await saveSettingsPatch({
      threshold_dbfs: -90,
      transcription_enabled: true,
    });
    await startLiveCapture();
    const firstCapture = await loadSnapshot();

    await startLiveCapture();
    const repeatedStart = await loadSnapshot();

    expect(repeatedStart.status.live_input_active).toBe(true);
    expect(repeatedStart.queue.pending_count).toBe(
      firstCapture.queue.pending_count,
    );
  });

  it("does not allocate simulated browser capture sessions while recording is unavailable", async () => {
    await stopLiveCapture();
    await saveSettingsPatch({
      recording_enabled: true,
      transcription_enabled: true,
      pause_all: false,
      threshold_dbfs: -90,
    });

    await startLiveCapture();
    const synced = await stopLiveCapture();
    const syncedJob = synced.queue.jobs.at(-1);
    const syncedCaptureNumber = browserCaptureNumber(syncedJob?.audio_path);
    expect(syncedCaptureNumber).toBeTypeOf("number");

    await saveSettingsPatch({
      recording_enabled: false,
      transcription_enabled: true,
    });
    const blocked = await startLiveCapture();

    expect(blocked.status.live_input_active).toBe(false);
    expect(blocked.status.tray_state).toBe("idle");

    await saveSettingsPatch({ recording_enabled: true });
    await startLiveCapture();
    const stopped = await stopLiveCapture();
    const nextJob = stopped.queue.jobs.at(-1);

    expect(browserCaptureNumber(nextJob?.audio_path)).toBe(
      (syncedCaptureNumber ?? 0) + 1,
    );

    await skipJob(syncedJob?.id ?? -1);
    await skipJob(nextJob?.id ?? -1);
    await saveSettingsPatch({ threshold_dbfs: -45 });
  });

  it("preserves a simulated browser capture when transcription is disabled mid-recording", async () => {
    await stopLiveCapture();
    await saveSettingsPatch({
      recording_enabled: true,
      threshold_dbfs: -90,
      transcription_enabled: true,
    });
    const active = await startLiveCapture();
    const pendingBefore = active.queue.pending_count;

    const disabled = await saveSettingsPatch({ transcription_enabled: false });

    expect(disabled.status.live_input_active).toBe(true);
    expect(disabled.status.mode).toBe("recording_only");
    expect(disabled.queue.pending_count).toBe(pendingBefore + 1);
    expect(disabled.queue.jobs.at(-1)).toMatchObject({
      model_id: active.settings.selected_model,
      status: "pending",
      error: null,
    });

    await stopLiveCapture();
  });

  it("does not retroactively queue a simulated browser capture when transcription is enabled mid-recording", async () => {
    await stopLiveCapture();
    await saveSettingsPatch({
      recording_enabled: true,
      threshold_dbfs: -90,
      transcription_enabled: false,
    });
    const active = await startLiveCapture();
    const pendingBefore = active.queue.pending_count;

    await saveSettingsPatch({ transcription_enabled: true });
    const stopped = await stopLiveCapture();

    expect(stopped.status.live_input_active).toBe(false);
    expect(stopped.queue.pending_count).toBe(pendingBefore);

    await saveSettingsPatch({ threshold_dbfs: -45 });
  });

  it("finalizes a simulated browser capture when recording is disabled or input is stopped", async () => {
    const cases = [
      {
        label: "recording disabled",
        end: () => saveSettingsPatch({ recording_enabled: false }),
        trayState: "idle",
      },
      {
        label: "input stopped",
        end: () => stopLiveCapture(),
        level: defaultLevelSnapshot(),
      },
    ];

    for (const { label, end, trayState, level } of cases) {
      await stopLiveCapture();
      await saveSettingsPatch({
        recording_enabled: true,
        threshold_dbfs: -90,
        transcription_enabled: true,
      });
      const active = await startLiveCapture();
      const pendingBefore = active.queue.pending_count;

      const ended = await end();

      expect(ended.status.live_input_active, label).toBe(false);
      if (trayState !== undefined) {
        expect(ended.status.tray_state, label).toBe(trayState);
      }
      if (level !== undefined) {
        expect(ended.status.level, label).toEqual(level);
      }
      expect(ended.queue.pending_count, label).toBe(pendingBefore + 1);
      expect(ended.queue.jobs.at(-1), label).toMatchObject({
        model_id: ended.settings.selected_model,
        status: "pending",
        error: null,
      });
    }
  });
});

describe("tauri source capture client (browser fallback)", () => {
  it("includes custom system-audio sources in browser fallback", async () => {
    await saveSettingsPatch({
      custom_sources: [
        {
          id: "spotify",
          label: "Spotify",
          title_patterns: ["Spotify"],
          auto_prompt: true,
        },
      ],
    });

    const sources = await loadRecognizedSources();

    expect(
      sources.some((source) => source.id === "spotify" && source.custom),
    ).toBe(true);
  });

  it("flips simulated source capture state on start and stop (locked-behaviors §10)", async () => {
    const initial = await loadSourceCaptureStatus();
    expect(initial.capturing).toBe(false);

    await startSourceCapture("meet");
    const active = await loadSourceCaptureStatus();
    expect(active.capturing).toBe(true);
    expect(active.detected).toMatchObject({
      source_id: "meet",
      label: "Google Meet",
    });

    await stopSourceCapture();
    const stopped = await loadSourceCaptureStatus();
    expect(stopped.capturing).toBe(false);
  });
});

describe("Activity read state (browser fallback)", () => {
  it("marks issue outcomes including completed warnings read without changing active work", async () => {
    const before = await enqueueAudioFiles([
      "/tmp/imported/read-failed.wav",
      "/tmp/imported/read-cancelled.wav",
      "/tmp/imported/read-skipped.wav",
      "/tmp/imported/read-completed-warning.wav",
      "/tmp/imported/keep-pending.wav",
    ]);
    const statuses = [
      "failed",
      "cancelled",
      "skipped",
      "completed",
      "pending",
    ] as const;
    const paths = [
      "/tmp/imported/read-failed.wav",
      "/tmp/imported/read-cancelled.wav",
      "/tmp/imported/read-skipped.wav",
      "/tmp/imported/read-completed-warning.wav",
      "/tmp/imported/keep-pending.wav",
    ];
    paths.forEach((audioPath, index) => {
      const job = before.queue.jobs.find(
        (candidate) => candidate.audio_path === audioPath,
      );
      expect(job).toBeDefined();
      if (job) {
        job.status = statuses[index];
        job.is_read = false;
        if (job.status === "completed") {
          job.issue = {
            severity: "warning",
            code: "transcript_artifact",
            message: "Transcript may contain an artifact",
            occurred_at: "2026-08-04T12:00:00.000Z",
          };
        }
      }
    });

    const marked = await markAllActivityRead();

    for (const audioPath of paths.slice(0, 4)) {
      expect(
        marked.queue.jobs.find((job) => job.audio_path === audioPath),
      ).toMatchObject({ is_read: true });
    }
    expect(
      marked.queue.jobs.find((job) => job.audio_path === paths[4]),
    ).toMatchObject({ status: "pending", is_read: false });
  });
});

describe("transcript text export browser fallback", () => {
  it("groups seeded browser transcripts by day and exports one UTF-8 text file per day", async () => {
    const blobs: Blob[] = [];
    const downloads: Array<{ fileName: string; blob: Blob }> = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return `blob:transcript-${blobs.length}`;
    });
    const revokeObjectURL = vi.fn();
    const createElement = vi.fn(() => ({
      href: "",
      download: "",
      click() {
        downloads.push({
          fileName: this.download,
          blob: blobs.at(-1) as Blob,
        });
      },
    }));
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    vi.stubGlobal("document", { createElement });
    seedBrowserFixtures({
      settings: {
        custom_sources: [
          {
            id: "team-room",
            label: "Team room",
            title_patterns: ["Team room"],
            auto_prompt: false,
          },
        ],
      },
      models: [],
      transcripts: [
        {
          transcript_path: "/tmp/WakeNote/20260824/100000-team-room.txt",
          audio_path: "/tmp/WakeNote/20260824/100000-team-room.m4a",
          recorded_at: "2026-08-24T10:00:00+09:00",
          text: "Later",
          source: "system",
          source_label: "team-room",
        },
        {
          transcript_path: "/tmp/WakeNote/20260823/180000.txt",
          audio_path: "/tmp/WakeNote/20260823/180000.m4a",
          recorded_at: "2026-08-23T18:00:00+09:00",
          text: "Yesterday",
        },
        {
          transcript_path: "/tmp/WakeNote/20260824/090000.txt",
          audio_path: "/tmp/WakeNote/20260824/090000.m4a",
          recorded_at: "2026-08-24T09:00:00+09:00",
          text: "Earlier",
        },
      ],
      reports: [],
      runs: [],
      meetings: [],
      openrouterApiKey: "",
      openaiApiKey: "",
    });

    try {
      await expect(loadTranscriptDays()).resolves.toEqual([
        { day: "2026-08-23", count: 1 },
        { day: "2026-08-24", count: 2 },
      ]);
      await expect(loadTranscriptsForDay("2026-08-24")).resolves.toHaveLength(
        2,
      );
      await expect(loadTranscriptsForDay("2099-01-01")).resolves.toEqual([]);

      await expect(exportAllTranscriptDays()).resolves.toEqual({
        destination_path: "Downloads",
        day_count: 2,
        transcript_count: 3,
      });
      await expect(exportTranscriptDay("2026-08-24")).resolves.toEqual({
        destination_path: "WakeNote-2026-08-24.txt",
        day_count: 1,
        transcript_count: 2,
      });

      expect(downloads.map(({ fileName }) => fileName)).toEqual([
        "WakeNote-2026-08-23.txt",
        "WakeNote-2026-08-24.txt",
        "WakeNote-2026-08-24.txt",
      ]);
      await expect(downloads[1].blob.text()).resolves.toBe(
        "2026-08-24 09:00:00 [Mic] - Earlier\n" +
          "2026-08-24 10:00:00 [Team room] - Later\n",
      );
      expect(revokeObjectURL).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("browser preview of saved meetings", () => {
  it("names a speaker until the name is cleared", async () => {
    seedBrowserFixtures(devFixtures(new Date("2026-08-24T12:00:00+09:00")));
    const id = "fixture-meeting-named";
    const names = async () => (await meetingDetail(id)).record.speaker_names;
    await nameMeetingSpeaker(id, "A", "  Minji \n Kim ");
    expect(await names()).toEqual({ A: "Minji Kim" });
    await nameMeetingSpeaker(id, "A", " ");
    expect(await names()).toEqual({});
  });

  it("renames, and moves to the Trash only what is not worked on", async () => {
    seedBrowserFixtures(devFixtures(new Date("2026-08-24T12:00:00+09:00")));
    const saved = await listMeetings();
    const done = saved.find(({ status }) => status === "completed")!;
    const running = saved.find(({ status }) => status === "processing")!;

    const named = await renameMeeting(done.id, "  Budget \n talk ");
    expect(named.title).toBe("Budget talk");
    expect((await renameMeeting(done.id, " ")).title).toBe("Budget talk");

    await setListVisibility({
      targets: [{ kind: "meeting", id: done.id }],
      hidden: true,
    });
    expect(await trashMeetings([done.id, running.id])).toEqual({
      removed_ids: [done.id],
      failures: [
        {
          id: running.id,
          error: "It is being transcribed. Cancel that first.",
        },
      ],
    });
    expect((await listMeetings()).map(({ id }) => id)).toEqual(
      saved.map(({ id }) => id).filter((id) => id !== done.id),
    );
    expect((await loadListVisibility()).meetings).toEqual([]);
  });
});
