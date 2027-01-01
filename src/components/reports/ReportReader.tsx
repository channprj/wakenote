import {
  ChevronLeftIcon,
  CircleAlertIcon,
  TriangleAlertIcon,
} from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { FindBar } from "@/components/meetings/FindBar";
import { startInView } from "@/components/meetings/passage";
import { Page } from "@/components/shell/Page";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty-state";
import { MarkdownDocument } from "@/components/ui/markdown";
import { Skeleton } from "@/components/ui/skeleton";
import { useKeptScroll } from "@/hooks/use-kept-scroll";
import { t, tx } from "@/i18n";
import { backendText } from "@/i18n/backend";
import type { ReportListEntry } from "@/lib/llm-report-runs";
import {
  describeReportSource,
  describeReport,
  formatDayRange,
  formatTimeOfDay,
  localDay,
  parseReportPeriod,
  reportTitle,
} from "@/lib/report-text";
import { loadLlmReportHistoryDetail } from "@/lib/tauri-client";
import { formatLocalTimestamp } from "@/lib/transcript-history";
import type { ReportActions, RunBlockers } from "./actions";
import {
  PassageTime,
  ReportPassagesContext,
  useReportPassages,
} from "./PassageTime";
import { ReportMenu } from "./ReportMenu";
import { RunDetails } from "./RunDetails";
import { useEscape } from "./use-escape";
import { BLOCK, REPORT_MATCHES, useReportFind } from "./use-report-find";

export type SavedReportEntry = Extract<ReportListEntry, { run: null }>;

/** One finished report: its text first, how it was made last. */
export function ReportReader({
  entry,
  hidden,
  blockers,
  actions,
  onBack,
}: {
  entry: SavedReportEntry;
  hidden: boolean;
  blockers: RunBlockers;
  actions: ReportActions;
  onBack: () => void;
}) {
  const { report, sourceRun } = entry;
  const { content, error, reload } = useReportContent(report.report_id);
  const body = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const loaded = content !== null;
  useKeptScroll(body, entry.key, loaded);
  useLayoutEffect(() => {
    if (loaded && body.current) startInView(body.current, BLOCK);
  }, [loaded]);
  const passages = useReportPassages(report.meeting?.id);
  // Find reads the text again once its times have become buttons.
  const find = useReportFind(
    text,
    body,
    content && passages ? `${content}\n` : content,
  );
  const today = localDay(new Date());
  const description = describeReport(
    entry.kind,
    parseReportPeriod(report.date_range),
    today,
  );
  const createdDay = localDay(new Date(entry.createdAt));

  return (
    <ReaderPage
      onBack={onBack}
      onEscape={find.open ? find.close : onBack}
      bodyRef={body}
      // The report opens with its own heading, so the bar names it only once
      // that heading has scrolled away.
      title={
        <span className="block truncate opacity-0 transition-opacity duration-180 group-data-[scrolled=true]/page:opacity-100">
          {(content && reportTitle(content)) || description}
        </span>
      }
      actions={
        find.open ? (
          <FindBar
            label={t("Find in report")}
            inputRef={find.inputRef}
            query={find.query}
            total={find.matches.length}
            position={find.position}
            onQueryChange={find.setQuery}
            onMove={find.move}
            onLeave={find.leave}
            onClose={find.close}
          />
        ) : (
          <>
            {content === null ? null : (
              <CopyButton
                size="default"
                text={content}
                aria-label={t("Copy report Markdown")}
              />
            )}
            <ReportMenu
              size="icon"
              entry={entry}
              hidden={hidden}
              blockers={blockers}
              actions={actions}
              find={content ? find : undefined}
            />
          </>
        )
      }
    >
      <p className="mb-5 text-sm text-muted-foreground tabular-nums">
        {[description, describeReportSource(report)]
          .filter(Boolean)
          .join(" · ")}
        {" · "}
        {tx("Written {when}", {
          when: (
            <time
              dateTime={entry.createdAt}
              title={formatLocalTimestamp(entry.createdAt)}
            >
              {t("{day} at {time}", {
                day: formatDayRange(createdDay, createdDay, today),
                time: formatTimeOfDay(entry.createdAt),
              })}
            </time>
          ),
        })}
      </p>

      {report.success_criteria_met === false ? (
        <p className="mb-5 flex items-start gap-2 text-sm text-warning">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
          <span className="prose-text">
            {t(
              "This report has not passed its quality check. Run details says why.",
            )}
          </span>
        </p>
      ) : null}

      {error ? (
        <EmptyState
          role="alert"
          icon={CircleAlertIcon}
          title={t("This report could not be opened")}
          description={backendText(error)}
          action={
            <Button type="button" size="sm" variant="outline" onClick={reload}>
              {t("Try again")}
            </Button>
          }
        />
      ) : content === null ? (
        <ReportSkeleton />
      ) : (
        <ReportPassagesContext value={passages}>
          <MarkdownDocument
            ref={text}
            className={REPORT_MATCHES}
            content={content}
            time={report.meeting ? PassageTime : undefined}
          />
        </ReportPassagesContext>
      )}

      {content === null ? null : (
        <div className="mt-12">
          <RunDetails
            report={report}
            run={sourceRun}
            onOpenIntegrations={actions.openIntegrations}
          />
        </div>
      )}
    </ReaderPage>
  );
}

/** Page of one report. Focus starts on the text, so the keyboard scrolls it. */
export function ReaderPage({
  onBack,
  onEscape = onBack,
  bodyRef,
  title,
  actions,
  children,
}: {
  onBack: () => void;
  onEscape?: () => void;
  bodyRef?: RefObject<HTMLDivElement | null>;
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const articleRef = useRef<HTMLElement>(null);
  useEffect(() => articleRef.current?.focus({ preventScroll: true }), []);
  useEscape(true, onEscape);
  return (
    <Page
      slot="report"
      width="narrow"
      bodyRef={bodyRef}
      leading={
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="-ml-2.5"
          onClick={onBack}
        >
          <ChevronLeftIcon data-icon="inline-start" />
          {t("Reports")}
        </Button>
      }
      title={title}
      actions={actions}
    >
      <article ref={articleRef} tabIndex={-1} className="pt-4 outline-none">
        {children}
      </article>
    </Page>
  );
}

function useReportContent(reportId: string) {
  const [attempt, setAttempt] = useState(0);
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setContent(null);
    setError(null);
    loadLlmReportHistoryDetail(reportId)
      .then((detail) => {
        if (!cancelled) setContent(detail.content);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reportId, attempt]);
  return { content, error, reload: () => setAttempt((count) => count + 1) };
}

function ReportSkeleton() {
  return (
    <div
      role="status"
      aria-label={t("Loading report")}
      className="grid gap-3.5"
    >
      <Skeleton className="mb-3 h-7 w-3/5" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-4/5" />
    </div>
  );
}
