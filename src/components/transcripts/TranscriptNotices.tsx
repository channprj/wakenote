import {
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export interface TranscriptNotice {
  id: string;
  tone: "waiting" | "progress" | "success" | "error";
  title: string;
  detail?: string;
  /** 0–100 when the total is known. */
  percent?: number;
  action?: { label: string; onSelect: () => void };
  onDismiss?: () => void;
}

/** Work that is running, finished, or failed, always in view above the text. */
export function TranscriptNotices({
  notices,
}: {
  notices: readonly TranscriptNotice[];
}) {
  return (
    <ul
      aria-label={t("Transcript activity")}
      className={cn("grid gap-1.5", notices.length > 0 && "mt-3 compact:mt-2")}
    >
      {notices.map((notice) => (
        <li
          key={notice.id}
          data-tone={notice.tone}
          className="relative flex min-h-9 min-w-0 items-center gap-2.5 overflow-hidden rounded-lg border bg-card py-1 pr-1 pl-3 text-sm compact:min-h-8 compact:py-0"
        >
          {notice.tone === "progress" ? (
            <Spinner
              role={undefined}
              aria-hidden="true"
              className="shrink-0 text-muted-foreground"
            />
          ) : notice.tone === "waiting" ? (
            <ClockIcon
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground"
            />
          ) : notice.tone === "success" ? (
            <CircleCheckIcon
              aria-hidden="true"
              className="size-4 shrink-0 text-success"
            />
          ) : (
            <CircleAlertIcon
              aria-hidden="true"
              className="size-4 shrink-0 text-destructive"
            />
          )}
          <p className="min-w-0 flex-1 py-0.5 break-keep overflow-wrap-anywhere narrow:line-clamp-2 narrow:py-0">
            <span
              role={notice.tone === "error" ? "alert" : "status"}
              className="mr-2 font-medium"
            >
              {notice.title}
            </span>
            {notice.detail ? (
              <span className="text-muted-foreground tabular-nums">
                {notice.detail}
              </span>
            ) : null}
          </p>
          {notice.action ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-foreground"
              onClick={notice.action.onSelect}
            >
              {notice.action.label}
            </Button>
          ) : null}
          {notice.onDismiss ? (
            <IconButton
              label={t("Dismiss: {title}", { title: notice.title })}
              onClick={notice.onDismiss}
            >
              <XIcon />
            </IconButton>
          ) : null}
          {notice.percent === undefined ? null : (
            <Progress
              aria-label={t("{title} progress", { title: notice.title })}
              value={notice.percent}
              className="absolute inset-x-0 bottom-0 h-0.5 rounded-none"
            />
          )}
        </li>
      ))}
    </ul>
  );
}
