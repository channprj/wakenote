import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { show, t, translate } from "@/i18n";
import type { SettingsSection } from "@/lib/navigation";
import { useOpenSetting } from "./open-setting";
import type { Content, Label } from "./settings-controls";

/** Goes to a setting on another settings page. */
export function OpenSettingButton({
  section,
  setting,
  children,
}: {
  section: SettingsSection;
  setting: Label;
  children: Label | ReactElement;
}) {
  const openSetting = useOpenSetting();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() => openSetting(section, setting)}
    >
      {show(children)}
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
  children: Content;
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
        {show(children)}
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
  feature: Label;
  reason: Label;
}) {
  return (
    <SettingNotice
      action={
        <OpenSettingButton
          section="integrations"
          setting="Text processing provider"
        >
          {t("Open Integrations")}
        </OpenSettingButton>
      }
    >
      {t("{feature} is on but cannot run. {reason}.", {
        feature: translate(feature),
        reason: translate(reason),
      })}
    </SettingNotice>
  );
}
