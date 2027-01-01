import { CircleCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import type { AppPermissions } from "@/lib/types";
import { SettingRow, SettingsGroup } from "./settings-controls";
import type { SettingsActions } from "./types";

/** One row for each missing permission, or one quiet line when none is. */
export function PermissionSettings({
  permissions,
  actions,
}: {
  permissions: AppPermissions;
  actions: SettingsActions;
}) {
  const missing = [
    {
      label: "Microphone permission" as const,
      allow: "Allow Microphone" as const,
      state: permissions.microphone,
      onFix: actions.onRequestMicrophonePermission,
    },
    {
      label: "Accessibility permission" as const,
      // macOS grants this one only in System Settings.
      allow: "Open System Settings" as const,
      state: permissions.accessibility,
      onFix: actions.onRequestAccessibilityPermission,
    },
    {
      label: "Screen Recording permission" as const,
      allow: "Allow Screen Recording" as const,
      state: permissions.screen_recording,
      onFix: actions.onRequestScreenRecordingPermission,
    },
  ].filter(({ state }) => state.status !== "granted");

  if (missing.length === 0) {
    return (
      <p
        data-setting="permissions"
        className="-mx-1 -mb-2 flex items-center gap-2 rounded-md px-1 py-0.5 text-xs text-muted-foreground data-[flash=true]:animate-flash"
      >
        <CircleCheckIcon
          aria-hidden="true"
          className="size-3.5 shrink-0 text-success"
        />
        {t("Microphone, Accessibility, and Screen Recording are allowed.")}
      </p>
    );
  }
  return (
    <div
      data-setting="permissions"
      className="rounded-xl data-[flash=true]:animate-flash"
    >
      <SettingsGroup
        title="Permissions"
        description="macOS asks you to allow these before WakeNote can use them."
      >
        {missing.map(({ label, allow, state, onFix }) => (
          <SettingRow
            key={label}
            label={label}
            description={backendText(state.detail)}
          >
            <StatusBadge tone="warning">{backendText(state.label)}</StatusBadge>
            {state.can_request || state.can_open_settings ? (
              <Button type="button" size="sm" variant="outline" onClick={onFix}>
                {state.can_request ? t(allow) : t("Open System Settings")}
              </Button>
            ) : null}
          </SettingRow>
        ))}
      </SettingsGroup>
    </div>
  );
}
