import { cleanup } from "@testing-library/react";
import { Tabs } from "radix-ui";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, vi } from "vitest";
import { SettingsPage } from "@/components/settings/SettingsPage";
import { SettingsSidebar } from "@/components/settings/SettingsSidebar";
import type { SettingsActions } from "@/components/settings/types";
import type { SettingsSection } from "@/lib/navigation";

/** Settings the way App mounts them: the tabs in the sidebar, the panel beside. */
export function SettingsHarness({
  onSectionChange = () => {},
  ...props
}: ComponentProps<typeof SettingsPage> & {
  onSectionChange?: (section: SettingsSection) => void;
}) {
  return (
    <Tabs.Root
      orientation="vertical"
      value={props.section}
      onValueChange={(value) => onSectionChange(value as SettingsSection)}
    >
      <SettingsSidebar
        section={props.section}
        onBack={() => {}}
        onJump={(entry) => onSectionChange(entry.section)}
      />
      <SettingsPage {...props} />
    </Tabs.Root>
  );
}

/** Browser features jsdom lacks and Radix controls need. */
export function installSettingsDom() {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
  Object.defineProperties(HTMLElement.prototype, {
    hasPointerCapture: { configurable: true, value: () => false },
    setPointerCapture: { configurable: true, value: () => {} },
    releasePointerCapture: { configurable: true, value: () => {} },
  });
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: () => {},
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  });
}

export function makeActions(): SettingsActions {
  return {
    onPatch: vi.fn(),
    onOpenSetting: vi.fn(),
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
}
