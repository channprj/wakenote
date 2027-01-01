import { CircleAlertIcon, CircleDashedIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import type { CaptureNotice } from "@/lib/capture-notices";
import { cn } from "@/lib/utils";

const TONE: Record<CaptureNotice["tone"], string> = {
  neutral: "text-muted-foreground",
  warning: "text-warning",
  danger: "text-destructive",
};

type Screen = Exclude<CaptureNotice["target"], "folder">;

const ACTION = {
  audio: "Audio settings",
  storage: "Choose folder",
  models: "Choose model",
  integrations: "Open Integrations",
  activity: "Open Activity",
} as const satisfies Record<Screen, string>;

/** Problems and unfinished setup, each with the button that resolves it. */
export function CaptureNotices({
  notices,
  onOpen,
  onKeepFolder,
  onChangeFolder,
}: {
  notices: readonly CaptureNotice[];
  onOpen: (target: Screen) => void;
  onKeepFolder: () => void;
  onChangeFolder: () => void;
}) {
  if (notices.length === 0) return null;
  return (
    <ul
      aria-label={t("Needs your attention")}
      className="mb-8 divide-y rounded-xl bg-card ring-1 ring-border compact:mb-2 compact:rounded-lg"
    >
      {notices.map((notice) => {
        const { target } = notice;
        const Icon =
          notice.tone === "neutral" ? CircleDashedIcon : CircleAlertIcon;
        return (
          <li
            key={notice.key}
            data-tone={notice.tone}
            role={notice.tone === "neutral" ? undefined : "alert"}
            className="flex items-center gap-3 px-4 py-3 compact:py-1 compact:pr-1 compact:pl-3"
          >
            <Icon
              aria-hidden="true"
              className={cn("size-4 shrink-0", TONE[notice.tone])}
            />
            <div className="min-w-0 flex-1 break-keep compact:flex compact:flex-wrap compact:gap-x-2">
              <p className="overflow-wrap-anywhere font-medium">
                {notice.title}
              </p>
              {notice.detail ? (
                <p
                  title={notice.raw && backendText(notice.raw)}
                  className="overflow-wrap-anywhere text-muted-foreground"
                >
                  {notice.detail}
                </p>
              ) : null}
            </div>
            {target === "folder" ? (
              <div className="flex shrink-0 gap-2">
                <NoticeButton onClick={onChangeFolder}>
                  {t("Change…")}
                </NoticeButton>
                <NoticeButton onClick={onKeepFolder}>{t("Keep")}</NoticeButton>
              </div>
            ) : (
              <NoticeButton onClick={() => onOpen(target)}>
                {t(ACTION[target])}
              </NoticeButton>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function NoticeButton(props: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return <Button type="button" size="sm" variant="outline" {...props} />;
}
