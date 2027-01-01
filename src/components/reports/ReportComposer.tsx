import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SelectAll } from "@/components/ui/select-all";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { t, tx } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { dayLabel } from "@/lib/day-label";
import {
  defaultSelectedDays,
  describeReportScope,
  periodPresets,
  REPORT_KINDS,
  reportComposerBlockedReason,
  selectedTranscriptCount,
  sortDaysDescending,
  toggleDaySelection,
} from "@/lib/report-composer";
import { countTranscripts, localDay } from "@/lib/report-text";
import type { TextRoute } from "@/lib/text-route";
import type { LlmReportKind, TranscriptDay } from "@/lib/types";

/** Starts a report: what to write, which days it covers, what it will use. */
export function ReportComposer({
  open,
  onOpenChange,
  days,
  daysLoading = false,
  daysError = null,
  routes,
  maxIterations,
  submitting = false,
  error = null,
  onReloadDays,
  onGenerate,
  onOpenIntegrationSettings,
  onOpenMeetings,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  days: readonly TranscriptDay[];
  daysLoading?: boolean;
  daysError?: string | null;
  routes: Record<LlmReportKind, TextRoute>;
  maxIterations: number;
  submitting?: boolean;
  error?: string | null;
  onReloadDays: () => void;
  onGenerate: (kind: LlmReportKind, days: readonly string[]) => void;
  onOpenIntegrationSettings: () => void;
  onOpenMeetings?: () => void;
}) {
  const [kind, setKind] = useState<LlmReportKind>("summary");
  const [selectedDays, setSelectedDays] = useState<Set<string>>(new Set());
  const wasOpenRef = useRef(false);
  const selectionEditedRef = useRef(false);
  const today = localDay(new Date());
  const orderedDays = useMemo(() => sortDaysDescending(days), [days]);
  const presets = useMemo(() => periodPresets(days, today), [days, today]);

  // Reopening should offer the newest transcripts, not a stale selection.
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      selectionEditedRef.current = false;
      setSelectedDays(defaultSelectedDays(days));
      return;
    }

    setSelectedDays((current) => {
      if (!selectionEditedRef.current) {
        return defaultSelectedDays(days);
      }
      const availableDays = new Set(days.map((day) => day.day));
      const next = new Set(
        [...current].filter((day) => availableDays.has(day)),
      );
      return next.size === current.size ? current : next;
    });
  }, [open, days]);

  const select = (next: Set<string>) => {
    selectionEditedRef.current = true;
    setSelectedDays(next);
  };

  const route = routes[kind];
  const blockedReason = reportComposerBlockedReason({
    providerBlockedReason: route.blockedReason,
    selectedTranscriptCount: selectedTranscriptCount(days, selectedDays),
  });
  const noDays = !daysLoading && !daysError && orderedDays.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-5"
        onOpenAutoFocus={(event) => {
          // Focus the dialog itself, so no control looks chosen already.
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (!blockedReason && !submitting) {
              onGenerate(kind, [...selectedDays].sort());
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("New report")}</DialogTitle>
            <DialogDescription className="sr-only">
              {t("Choose what to write and which days it covers.")}
            </DialogDescription>
          </DialogHeader>

          <div className="-mx-5 flex min-h-0 flex-col gap-5 overflow-y-auto px-5 pb-1">
            <fieldset className="min-w-0">
              <Legend>{t("What to write")}</Legend>
              <div className="grid grid-cols-2 gap-2 narrow:grid-cols-1">
                {REPORT_KINDS.map((entry) => (
                  <label
                    key={entry.kind}
                    className="relative rounded-lg border p-3 transition-[background-color,border-color] hover:bg-accent has-checked:border-primary has-checked:bg-primary/8 has-focus-visible:ring-3 has-focus-visible:ring-focus"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">
                        {t(entry.label)}
                      </span>
                      <input
                        type="radio"
                        name="report-kind"
                        value={entry.kind}
                        checked={kind === entry.kind}
                        onChange={() => setKind(entry.kind)}
                        className="size-4 shrink-0 appearance-none rounded-full border border-control bg-card outline-none checked:border-5 checked:border-primary"
                      />
                    </span>
                    <span className="mt-1 block pr-3 text-xs text-muted-foreground">
                      {t(entry.description)}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="min-w-0">
              <Legend>{t("What it covers")}</Legend>
              {daysError ? (
                <Problem>
                  <AlertDescription>
                    {t("The days could not be loaded. {error}", {
                      error: backendText(daysError),
                    })}
                  </AlertDescription>
                  <AlertAction>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={onReloadDays}
                    >
                      {t("Try again")}
                    </Button>
                  </AlertAction>
                </Problem>
              ) : noDays ? (
                <p className="text-sm text-muted-foreground prose-text">
                  {t(
                    "There are no transcripts yet. Record something first, and its day appears here.",
                  )}
                </p>
              ) : orderedDays.length === 0 ? (
                <div role="status" aria-label={t("Loading days")}>
                  <Skeleton className="mb-2.5 h-7 w-3/5" />
                  <Skeleton className="h-28 w-full rounded-lg" />
                </div>
              ) : (
                <>
                  {presets.length > 1 ? (
                    <div className="mb-2.5 flex flex-wrap gap-1.5">
                      {presets.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          aria-pressed={
                            preset.days.length === selectedDays.size &&
                            preset.days.every((day) => selectedDays.has(day))
                          }
                          onClick={() => select(new Set(preset.days))}
                          className="h-7 rounded-full border border-input px-3 text-sm transition-[color,background-color,border-color] outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-focus aria-pressed:border-primary aria-pressed:bg-primary/8 aria-pressed:text-primary"
                        >
                          {t(preset.label)}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="overflow-hidden rounded-lg border">
                    <SelectAll
                      total={orderedDays.length}
                      selected={selectedDays.size}
                      onSelectAll={() =>
                        select(new Set(orderedDays.map((day) => day.day)))
                      }
                      onClear={() => select(new Set())}
                      // The first line of the list, in line with its boxes.
                      className="mr-0 h-9 gap-3 rounded-none border-b px-3 compact:h-8 narrow:[&>span]:not-sr-only"
                    />
                    <ul className="max-h-51 divide-y overflow-y-auto overscroll-contain">
                      {orderedDays.map((day) => {
                        const label = dayLabel(day.day, today);
                        return (
                          <li key={day.day}>
                            <label className="flex h-10 items-center gap-3 px-3 transition-colors hover:bg-accent compact:h-8">
                              <Checkbox
                                checked={selectedDays.has(day.day)}
                                onCheckedChange={() =>
                                  select(
                                    toggleDaySelection(selectedDays, day.day),
                                  )
                                }
                              />
                              <span className="min-w-0 flex-1 truncate text-sm">
                                {label.title}
                                {label.detail ? (
                                  <span className="text-muted-foreground">
                                    {" "}
                                    {label.detail}
                                  </span>
                                ) : null}
                              </span>
                              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                {countTranscripts(day.count)}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </>
              )}
              <p className="mt-2.5 text-xs text-muted-foreground">
                {tx(
                  "Meetings are not included. Summarize them from {meetings}.",
                  {
                    meetings: onOpenMeetings ? (
                      <button
                        type="button"
                        onClick={onOpenMeetings}
                        className="rounded-sm text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-focus"
                      >
                        {t("Meetings")}
                      </button>
                    ) : (
                      t("Meetings")
                    ),
                  },
                )}
              </p>
            </fieldset>

            {error ? (
              <Problem>
                <AlertDescription>{backendText(error)}</AlertDescription>
              </Problem>
            ) : null}
          </div>

          <DialogFooter className="min-[600px]:flex-nowrap items-center gap-3">
            <div
              role="status"
              className="min-w-0 flex-1 text-xs text-muted-foreground narrow:basis-full"
            >
              {route.blockedReason ? (
                <p className="flex items-start gap-2 text-warning">
                  <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
                  <span>{blockedReason}</span>
                </p>
              ) : noDays ? null : blockedReason ? (
                <p>{daysLoading ? null : blockedReason}</p>
              ) : (
                <>
                  <p className="text-foreground">
                    {describeReportScope(days, selectedDays, today)}
                  </p>
                  <p className="truncate" title={route.model}>
                    {t(
                      maxIterations === 1
                        ? "{model} on {provider}, up to {count} pass"
                        : "{model} on {provider}, up to {count} passes",
                      {
                        model: route.model.split("/").pop() ?? "",
                        provider: route.providerLabel,
                        count: maxIterations,
                      },
                    )}
                  </p>
                </>
              )}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                {t("Cancel")}
              </Button>
              {route.blockedReason ? (
                <Button type="button" onClick={onOpenIntegrationSettings}>
                  {t("Open Integrations")}
                </Button>
              ) : (
                <Button
                  type="submit"
                  disabled={blockedReason !== null || submitting}
                >
                  {submitting ? (
                    <Spinner
                      role="presentation"
                      aria-label={undefined}
                      data-icon="inline-start"
                    />
                  ) : null}
                  {t(kind === "summary" ? "Write summary" : "Write report")}
                </Button>
              )}
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Legend({ children }: { children: ReactNode }) {
  return <legend className="mb-2 text-sm font-medium">{children}</legend>;
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      {children}
    </Alert>
  );
}
