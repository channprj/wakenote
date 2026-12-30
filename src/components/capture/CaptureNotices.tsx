import { CircleAlertIcon, CircleDashedIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CaptureNotice } from "@/lib/capture-notices";
import { cn } from "@/lib/utils";

const TONE: Record<CaptureNotice["tone"], string> = {
  neutral: "text-muted-foreground",
  warning: "text-warning",
  danger: "text-destructive",
};

const ACTION: Record<CaptureNotice["target"], string> = {
  audio: "Audio settings",
  storage: "Choose folder",
  models: "Choose model",
  integrations: "Open Integrations",
  activity: "Open Activity",
};

/** Problems and unfinished setup, each with the button that resolves it. */
export function CaptureNotices({
  notices,
  onOpen,
}: {
  notices: readonly CaptureNotice[];
  onOpen: (target: CaptureNotice["target"]) => void;
}) {
  if (notices.length === 0) return null;
  return (
    <ul
      aria-label="Needs your attention"
      className="mb-8 divide-y rounded-xl bg-card ring-1 ring-border"
    >
      {notices.map((notice) => {
        const Icon =
          notice.tone === "neutral" ? CircleDashedIcon : CircleAlertIcon;
        return (
          <li
            key={notice.key}
            data-tone={notice.tone}
            role={notice.tone === "neutral" ? undefined : "alert"}
            className="flex items-center gap-3 px-4 py-3"
          >
            <Icon
              aria-hidden="true"
              className={cn("size-4 shrink-0", TONE[notice.tone])}
            />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{notice.title}</p>
              <p
                title={notice.raw}
                className="overflow-wrap-anywhere text-muted-foreground"
              >
                {notice.detail}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onOpen(notice.target)}
            >
              {ACTION[notice.target]}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
