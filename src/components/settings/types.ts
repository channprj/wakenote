import type { AppSettings, RecentTranscript } from "@/lib/types";
import type { PermissionFeature } from "@/lib/permission-guidance";
import type { OpenSetting } from "./open-setting";

export interface SettingsActions {
  onPatch: (patch: Partial<AppSettings>) => void | Promise<void>;
  /** Explicit editors await persistence and display failures beside their draft. */
  onSavePatch?: (patch: Partial<AppSettings>) => Promise<void>;
  /** Loads the devices again when a list of them opens. */
  onListMicrophones?: () => void;
  onPermissionRequired: (feature: PermissionFeature) => Promise<boolean>;
  onPreviewSubtitle: (patch: Partial<AppSettings>) => void | Promise<void>;
  onSetMicrophoneInputVolume: (
    deviceId: string,
    volumePercent: number,
  ) => void | Promise<void>;
  onSuspendDictationShortcut: () => void | Promise<void>;
  onResumeDictationShortcut: () => void | Promise<void>;
  onPressedModifierShortcut: () => Promise<string | null>;
  onOpenDictationHistory?: (entry?: RecentTranscript) => void;
  onOpenTranscriptionCosts?: () => void;
  onOpenTour?: () => void;
  onOpenSetting: OpenSetting;
  onChooseSaveRoot: () => void;
  onRevealSaveFolder: () => void;
  onChooseModelDirectory: () => void;
  onOpenDictionaryFile: () => void;
  onReloadDictionaryFile: () => void;
  onRequestAccessibilityPermission: () => void;
  onRequestMicrophonePermission: () => void;
  onRequestScreenRecordingPermission: () => void;
  onVerifyModel: (modelId: string) => void;
  onDownloadModel: (modelId: string) => void;
  onCancelModelDownload: (modelId: string) => void;
  onDeleteModel: (modelId: string) => void;
  onSaveOpenRouterApiKey: (apiKey: string) => void | Promise<void>;
  onDeleteOpenRouterApiKey: () => void | Promise<void>;
  onSaveOpenAiApiKey: (apiKey: string) => void | Promise<void>;
  onDeleteOpenAiApiKey: () => void | Promise<void>;
  onSaveSonioxApiKey: (apiKey: string) => void | Promise<void>;
  onDeleteSonioxApiKey: () => void | Promise<void>;
  onSaveChatEndpoint: SettingsActions["onSaveCustomEndpoint"];
  onDeleteChatEndpoint: () => void | Promise<void>;
  onSaveCustomEndpoint: (endpoint: {
    baseUrl: string;
    model: string;
    apiKey: string;
  }) => void | Promise<void>;
  onDeleteCustomEndpoint: () => void | Promise<void>;
}
