import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { SettingsSection } from "@/lib/navigation";
import { settingsSectionLabel } from "./search";

/** Goes to another settings page through its tab, which also moves focus there. */
export function OpenSectionButton({
  section,
  label = `Open ${settingsSectionLabel(section)}`,
}: {
  section: SettingsSection;
  label?: string;
}) {
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() =>
        document
          .querySelector<HTMLElement>(`[role="tab"][id$="-trigger-${section}"]`)
          ?.focus()
      }
    >
      {label}
    </Button>
  );
}

/** A row that says what is wrong with the setting above, and how to fix it. */
export function SettingNotice({
  tone = "warning",
  action,
  children,
}: {
  tone?: "warning" | "danger";
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-12 items-center gap-2.5 px-4 py-2.5">
      {tone === "danger" ? (
        <CircleAlertIcon
          aria-hidden="true"
          className="size-4 shrink-0 text-destructive"
        />
      ) : (
        <TriangleAlertIcon
          aria-hidden="true"
          className="size-4 shrink-0 text-warning"
        />
      )}
      <p role="alert" className="min-w-0 flex-1 text-sm prose-text">
        {children}
      </p>
      {action}
    </div>
  );
}

/** Text features send words to a provider; this says when it is not set up. */
export function ProviderNotice({
  feature,
  reason,
}: {
  feature: string;
  reason: string;
}) {
  return (
    <SettingNotice action={<OpenSectionButton section="integrations" />}>
      {feature} is on but cannot run. {reason}.
    </SettingNotice>
  );
}
