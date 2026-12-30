import {
  BanIcon,
  CheckIcon,
  CircleAlertIcon,
  ClockIcon,
  RotateCwIcon,
} from "lucide-react";
import { memo, type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CopyButton } from "@/components/ui/copy-button";
import { Spinner } from "@/components/ui/spinner";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import { cn } from "@/lib/utils";
import {
  formatWebhookPayload,
  getWebhookHistoryDetail,
  isRecentWebhook,
  type WebhookHistoryDetail,
  type WebhookHistoryEntry,
  webhookFailed,
  webhookReason,
  webhookResult,
} from "@/lib/webhook-history";
import { Disclosure } from "./Disclosure";
import { toggleRow } from "./follow-opening";

export interface WebhookRowProps {
  entry: WebhookHistoryEntry;
  /** It failed and can be sent again. */
  retryable: boolean;
  /** Keeps the place of Retry, so the outcome of every row ends at one edge. */
  retryColumn: boolean;
  /** Any retry is running; only one can. */
  busy: boolean;
  retrying: boolean;
  selected: boolean;
  selecting: boolean;
  open: boolean;
  onToggleOpen: (id: string) => void;
  onToggleSelected: (id: string, extend: boolean) => void;
  onRetry: (id: string) => void;
}

const RETRY_COLUMN = "min-w-16 shrink-0 text-right";

export const WebhookRow = memo(function WebhookRow({
  entry,
  retryable,
  retryColumn,
  busy,
  retrying,
  selected,
  selecting,
  open,
  onToggleOpen,
  onToggleSelected,
  onRetry,
}: WebhookRowProps) {
  const id = entry.event_id;
  const detailsId = `webhook-details-${id}`;
  const created = formatLocalTimestamp(new Date(entry.created_at_ms));
  const failed = webhookFailed(entry);
  const blocked = failed && entry.retry_blocked_reason === "settings_changed";
  const result = webhookResult(entry);
  const described = `${result}, sent ${created.slice(11, 16)}`;
  return (
    <li
      data-event-id={id}
      className={cn(
        "-mx-3 rounded-lg transition-colors duration-120",
        selected ? "bg-primary/10" : open && "bg-foreground/4",
      )}
    >
      <div
        className={cn(
          "group/row flex min-h-10 items-center gap-3 rounded-lg px-3 compact:min-h-7",
          !selected && "hover:bg-accent",
        )}
      >
        <span className="grid size-4 shrink-0">
          <span
            className={cn(
              "col-start-1 row-start-1 grid place-items-center",
              retryable &&
                "transition-opacity duration-120 group-has-[[data-slot=checkbox]:focus-visible]/row:opacity-0 group-hover/row:opacity-0",
              retryable && selecting && "opacity-0",
            )}
          >
            <StatusIcon entry={entry} retrying={retrying} />
          </span>
          {retryable ? (
            <Checkbox
              aria-label={`Select ${described}`}
              checked={selected}
              disabled={busy}
              onClick={(event) => onToggleSelected(id, event.shiftKey)}
              className={cn(
                "col-start-1 row-start-1 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100",
                selecting && "opacity-100",
              )}
            />
          ) : null}
        </span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? detailsId : undefined}
          onClick={toggleRow(open, () => onToggleOpen(id))}
          className="-mx-1.5 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md px-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-focus"
        >
          <time
            dateTime={new Date(entry.created_at_ms).toISOString()}
            title={created}
            className="w-9 shrink-0 text-xs text-muted-foreground tabular-nums"
          >
            {created.slice(11, 16)}
          </time>
          <span
            className={cn(
              "min-w-0 flex-1 truncate",
              !entry.transcript_preview && "text-muted-foreground",
            )}
          >
            {entry.transcript_preview || "No transcript text"}
          </span>
          {entry.attempt_count > 1 ? (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {entry.attempt_count} attempts
            </span>
          ) : null}
          <span
            className={cn(
              "shrink-0 text-xs tabular-nums",
              failed ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {result}
          </span>
          {retryColumn && !retryable ? (
            <span
              title={blocked ? webhookReason("settings_changed") : undefined}
              className={cn(RETRY_COLUMN, "text-xs text-muted-foreground")}
            >
              {blocked ? "Can't retry" : null}
            </span>
          ) : null}
        </button>
        {retryable ? (
          <span className={RETRY_COLUMN}>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="compact:h-6"
              aria-label={`Retry ${described}`}
              disabled={busy}
              onClick={() => onRetry(id)}
            >
              Retry
            </Button>
          </span>
        ) : null}
      </div>
      <Disclosure id={detailsId} open={open}>
        <WebhookDetails entry={entry} />
      </Disclosure>
    </li>
  );
});

function StatusIcon({
  entry,
  retrying,
}: {
  entry: WebhookHistoryEntry;
  retrying: boolean;
}) {
  if (retrying || entry.status === "sending" || entry.status === "retrying") {
    return <Spinner aria-label="Sending" className="text-primary" />;
  }
  if (webhookFailed(entry)) {
    return (
      <CircleAlertIcon
        role="img"
        aria-label="Failed"
        className="size-4 text-destructive"
      />
    );
  }
  const Icon =
    entry.status === "succeeded"
      ? CheckIcon
      : entry.status === "queued"
        ? ClockIcon
        : BanIcon;
  return <Icon aria-hidden="true" className="size-4 text-faint" />;
}

function WebhookDetails({ entry }: { entry: WebhookHistoryEntry }) {
  const blocked = webhookFailed(entry) && entry.retry_blocked_reason;
  return (
    <div className="space-y-4 pt-1 pr-3 pb-4 pl-10">
      {blocked ? (
        <p className="flex items-center gap-2 text-sm prose-text">
          <RotateCwIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
          {webhookReason(blocked)}
        </p>
      ) : null}
      <WebhookContent entry={entry} />
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1.5 text-xs">
        <Field label="Response">
          {webhookResult(entry)}
          {entry.status !== "failed" && entry.http_status !== null
            ? ` (${entry.http_status})`
            : null}
          {entry.elapsed_ms !== null
            ? ` after ${entry.elapsed_ms.toLocaleString("en-US")} ms`
            : null}
        </Field>
        <Field label="Attempts">
          {entry.attempt_count}
          {entry.manual_retries > 0
            ? `, ${entry.manual_retries} manual ${entry.manual_retries === 1 ? "retry" : "retries"}`
            : null}
        </Field>
        <Field label="Created">
          {formatLocalTimestamp(new Date(entry.created_at_ms))}
        </Field>
        <Field label="Destination">{entry.endpoint_origin}</Field>
        <Field label="Format">
          {entry.payload_format === "json" ? "JSON" : "Text only"},{" "}
          {entry.body_bytes.toLocaleString("en-US")} bytes
        </Field>
        <Field label="Event ID">
          <span className="flex items-start gap-1">
            <span className="wrap-anywhere">{entry.event_id}</span>
            <CopyButton
              iconOnly
              text={entry.event_id}
              label="Copy event ID"
              size="icon-xs"
              className="-my-1.5"
            />
          </span>
        </Field>
      </dl>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 tabular-nums wrap-anywhere select-text">
        {children}
      </dd>
    </>
  );
}

function WebhookContent({ entry }: { entry: WebhookHistoryEntry }) {
  const [detail, setDetail] = useState<WebhookHistoryDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError(null);
    setDetail(null);
    getWebhookHistoryDetail(entry.event_id).then(
      (result) => {
        if (!active) return;
        if (
          result?.event_id === entry.event_id &&
          isRecentWebhook(result, Date.now())
        ) {
          setDetail(result);
        } else {
          setError(
            "This request is no longer available. History keeps the last 24 hours.",
          );
        }
      },
      () => {
        if (active) setError("The request content could not be loaded.");
      },
    );
    return () => {
      active = false;
    };
  }, [entry.event_id, attempt]);

  if (error) {
    return (
      <p role="alert" className="flex items-center gap-2 text-sm">
        {error}
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => setAttempt((current) => current + 1)}
        >
          Try again
        </Button>
      </p>
    );
  }
  if (!detail) {
    return (
      <p className="text-sm text-muted-foreground">Loading the request…</p>
    );
  }
  const payload = formatWebhookPayload(detail.payload);
  return (
    <>
      <p
        className={cn(
          "max-w-[68ch] text-base/6 whitespace-pre-wrap select-text prose-text",
          !detail.transcript_text && "text-sm text-muted-foreground",
        )}
      >
        {detail.transcript_text ||
          "This request did not include transcript text."}
      </p>
      {entry.payload_format === "json" ? (
        <figure className="relative rounded-md bg-muted">
          <figcaption className="flex h-9 items-center justify-between pr-1.5 pl-3 text-xs text-muted-foreground">
            Request body
            <CopyButton
              iconOnly
              text={detail.payload}
              label="Copy request body"
              size="icon-xs"
            />
          </figcaption>
          <pre
            tabIndex={0}
            className="max-h-72 overflow-y-auto px-3 pb-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere select-text"
          >
            {payload}
          </pre>
        </figure>
      ) : null}
    </>
  );
}
