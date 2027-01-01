import { Tabs } from "radix-ui";
import { useEffect, useRef } from "react";
import { Page } from "@/components/shell/Page";
import { t } from "@/i18n";
import type { SettingsSection } from "@/lib/navigation";
import type { AppSnapshot } from "@/lib/types";
import { AudioSettings } from "./AudioSettings";
import { DictationSettings } from "./DictationSettings";
import { DictionarySettingsCard } from "./DictionarySettingsCard";
import { GeneralSettings } from "./GeneralSettings";
import { IntegrationsSettings } from "./IntegrationsSettings";
import { ModelsSettings } from "./ModelsSettings";
import { OpenSettingContext } from "./open-setting";
import { settingsSectionLabel } from "./search";
import { revealSetting } from "./setting-id";
import { SettingsStack } from "./settings-controls";
import { StorageSettings } from "./StorageSettings";
import { SubtitlesSettings } from "./SubtitlesSettings";
import type { SettingsActions } from "./types";

/** A setting to scroll to; `key` changes even when the same one is reopened. */
export interface SettingsTarget {
  label: string;
  /** Shown instead when the current settings hide `label`. */
  fallback?: string;
  key: number;
}

/** Panel of the settings `Tabs` root; the tabs are in `SettingsSidebar`. */
export function SettingsPage({
  section,
  target,
  snapshot,
  actions,
}: {
  section: SettingsSection;
  target?: SettingsTarget | null;
  snapshot: AppSnapshot;
  actions: SettingsActions;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!target || !bodyRef.current) return;
    return revealSetting(bodyRef.current, target.label, target.fallback);
  }, [target?.key]);

  return (
    <Tabs.Content value={section} tabIndex={-1} className="h-full outline-none">
      <Page
        key={section}
        slot="settings"
        width="narrow"
        title={t(settingsSectionLabel(section))}
        bodyRef={bodyRef}
      >
        <div data-slot="settings-section" data-section={section}>
          <OpenSettingContext value={actions.onOpenSetting}>
            <SettingsSectionContent
              section={section}
              snapshot={snapshot}
              actions={actions}
            />
          </OpenSettingContext>
        </div>
      </Page>
    </Tabs.Content>
  );
}

export function SettingsSectionContent({
  section,
  snapshot,
  actions,
}: {
  section: SettingsSection;
  snapshot: AppSnapshot;
  actions: SettingsActions;
}) {
  switch (section) {
    case "general":
      return (
        <GeneralSettings
          settings={snapshot.settings}
          onPatch={actions.onPatch}
          onOpenTour={actions.onOpenTour}
        />
      );
    case "audio":
      return <AudioSettings snapshot={snapshot} actions={actions} />;
    case "dictation":
      return <DictationSettings snapshot={snapshot} actions={actions} />;
    case "dictionary":
      return (
        <SettingsStack>
          <DictionarySettingsCard
            settings={snapshot.settings}
            status={snapshot.dictionary_file_status}
            onPatch={actions.onSavePatch ?? actions.onPatch}
            onOpenFile={actions.onOpenDictionaryFile}
            onReloadFile={actions.onReloadDictionaryFile}
          />
        </SettingsStack>
      );
    case "subtitles":
      return <SubtitlesSettings snapshot={snapshot} actions={actions} />;
    case "models":
      return <ModelsSettings snapshot={snapshot} actions={actions} />;
    case "storage":
      return <StorageSettings settings={snapshot.settings} actions={actions} />;
    case "integrations":
      return <IntegrationsSettings snapshot={snapshot} actions={actions} />;
  }
}
