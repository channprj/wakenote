import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { mockSnapshot } from "@/lib/app-state";
import type { AppSnapshot } from "@/lib/types";
import { SETTINGS_SECTIONS, type SettingsSection } from "@/lib/navigation";
import { dictationMicrophoneSummary } from "./DictationSettings";
import { SettingsHarness as SettingsPage } from "@/test-fixtures/settings-harness";
import type { SettingsActions } from "./types";

const actions: SettingsActions = {
  onPatch: vi.fn(),
  onPermissionRequired: vi.fn().mockResolvedValue(true),
  onPreviewSubtitle: vi.fn(),
  onSetMicrophoneInputVolume: vi.fn(),
  onSuspendDictationShortcut: vi.fn(),
  onResumeDictationShortcut: vi.fn(),
  onPressedModifierShortcut: vi.fn().mockResolvedValue(null),
  onChooseSaveRoot: vi.fn(),
  onRevealSaveFolder: vi.fn(),
  onChooseModelDirectory: vi.fn(),
  onOpenDictionaryFile: vi.fn(),
  onReloadDictionaryFile: vi.fn(),
  onRequestAccessibilityPermission: vi.fn(),
  onRequestMicrophonePermission: vi.fn(),
  onRequestScreenRecordingPermission: vi.fn(),
  onVerifyModel: vi.fn(),
  onDownloadModel: vi.fn(),
  onCancelModelDownload: vi.fn(),
  onDeleteModel: vi.fn(),
  onSaveOpenRouterApiKey: vi.fn(),
  onDeleteOpenRouterApiKey: vi.fn(),
  onSaveOpenAiApiKey: vi.fn(),
  onDeleteOpenAiApiKey: vi.fn(),
  onSaveSonioxApiKey: vi.fn(),
  onDeleteSonioxApiKey: vi.fn(),
  onSaveCustomEndpoint: vi.fn(),
  onDeleteCustomEndpoint: vi.fn(),
  onSaveChatEndpoint: vi.fn(),
  onDeleteChatEndpoint: vi.fn(),
};

function renderSection(
  section: SettingsSection,
  snapshot: AppSnapshot = mockSnapshot(),
) {
  return renderToStaticMarkup(
    <SettingsPage
      section={section}
      onSectionChange={() => {}}
      snapshot={snapshot}
      actions={actions}
    />,
  );
}

describe("Dictation microphone summary", () => {
  it("distinguishes one Primary from automatic two-input priority", () => {
    expect(
      dictationMicrophoneSummary([{ id: "wired", label: "Wired" }]),
    ).toEqual({ label: "Primary only", description: "Wired" });
    expect(
      dictationMicrophoneSummary([
        { id: "wired", label: "Wired" },
        { id: "wireless", label: "Wireless" },
      ]),
    ).toEqual({
      label: "Automatic priority",
      description: "Wired + Wireless",
    });
  });
});

describe("SettingsPage ownership", () => {
  it("keeps application and window behavior in General", () => {
    const markup = renderSection("general");

    expect(markup).toContain("Launch at login");
    expect(markup).toContain("Show Dock icon");
    expect(markup).not.toContain("Threshold");
  });

  it("keeps input, permission, and timing controls in Audio", () => {
    const snapshot = mockSnapshot();
    snapshot.permissions.accessibility = {
      status: "denied",
      label: "Needs access",
      detail:
        "WakeNote needs Accessibility access to type Dictation results at the cursor.",
      can_request: true,
      can_open_settings: true,
    };
    const markup = renderSection("audio", snapshot);

    expect(markup).toContain("Microphone Permission");
    expect(markup).toContain("Accessibility Permission");
    expect(markup).toContain(
      "WakeNote needs Accessibility access to type Dictation results",
    );
    expect(markup).toContain('aria-label="Primary microphone"');
    expect(markup).toContain('aria-label="Secondary microphone"');
    expect(markup).toContain("1 / 2 selected");
    expect(markup).toContain("Microphone processing");
    expect(markup).toContain("Input monitoring uses Primary only.");
    expect(markup).toContain("Threshold");
    expect(markup).not.toContain("OpenRouter API Key");
  });

  it("keeps language, translation, filtering, and model files in Transcription", () => {
    const models = renderSection("models");

    expect(models).toContain("Transcription language hints");
    expect(models).toContain("Translate transcripts");
    expect(models).toContain("Hide low-confidence transcripts");
    expect(models).toContain("Model Directory");
    expect(renderSection("storage")).toContain("Save Root");
  });

  it("keeps shortcut dictation in its own settings section", () => {
    const snapshot = mockSnapshot();
    snapshot.settings.capture_microphones = [
      { id: "input-1-wired", label: "Wired" },
      { id: "input-2-wireless", label: "Wireless" },
    ];
    const markup = renderSection("dictation", snapshot);

    expect(markup).toContain("Dictation hotkeys");
    expect(markup).toContain("Enable shortcut dictation");
    expect(markup).toContain("Hold-to-dictate hotkey");
    expect(markup).toContain("Toggle dictation hotkey");
    expect(markup).toContain("Dictation language");
    expect(markup).toContain("Dictation model");
    expect(markup).toContain("Dictation microphones");
    expect(markup).toContain("Automatic priority");
    expect(markup).toContain("Wired + Wireless");
    expect(markup).toContain(
      "Uses the Primary and optional Secondary selected in Audio",
    );
    expect(markup).toContain("Copy result to clipboard");
    expect(markup).toContain("Remove trailing space");
    expect(markup).toContain("Start sound");
    expect(markup).toContain("Stop sound");
    expect(markup).toContain("Cue volume");
    expect(markup).toContain("Bubble position");
    expect(markup).toContain("Auto-detect");
    expect(markup).toContain(
      "Hold to record. Release to transcribe and type at the cursor.",
    );
    expect(markup).toContain("Press once to record, then press again");
  });

  it("separates integrations, subtitles, and auto-typing", () => {
    const integrations = renderSection("integrations");
    const subtitles = renderSection("subtitles");
    const dictation = renderSection("dictation");

    expect(integrations).toContain("OpenRouter");
    expect(integrations).toContain("External AI API keys");
    expect(integrations).toContain("OpenAI");
    expect(integrations).toContain("Soniox");
    expect(integrations).toContain(
      "Async V6 and Real-time V6 speech recognition.",
    );
    expect(integrations).not.toContain("V5");
    expect(integrations).toContain("Detailed report provider");
    expect(integrations).not.toContain("Show subtitles");
    expect(integrations).toContain("Webhook");
    expect(integrations).not.toContain("Auto-type transcripts into cursor");
    expect(subtitles).toContain("Show subtitles");
    expect(subtitles).toContain("Minimum subtitle duration");
    expect(subtitles).toContain("Subtitle animation");
    expect(dictation).toContain("Auto-type transcripts into cursor");
  });

  it("lists every settings section as a tab", () => {
    const markup = renderSection("general");

    expect(markup.match(/role="tab"/g)).toHaveLength(SETTINGS_SECTIONS.length);
    for (const { label } of SETTINGS_SECTIONS) {
      expect(markup).toContain(label);
    }
  });
});
