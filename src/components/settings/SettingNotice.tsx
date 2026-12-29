import { TriangleAlertIcon } from "lucide-react";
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

/** A row that says why the setting above cannot work, and how to fix it. */
export function SettingNotice({
  role = "status",
  action,
  children,
}: {
  role?: "status" | "alert";
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2.5">
      <TriangleAlertIcon
        aria-hidden="true"
        className="size-4 shrink-0 text-warning"
      />
      <p role={role} className="min-w-0 flex-1 text-sm prose-text">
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
