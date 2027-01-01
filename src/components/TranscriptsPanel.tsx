import { useMemo } from "react";
import { useListVisibility } from "@/hooks/use-list-visibility";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { projectListItems } from "@/lib/list-visibility";
import type { SettingsSection } from "@/lib/navigation";
import type { TranslationPreferences } from "@/lib/text-translation";
import { transcriptDayFromRecordingReference } from "@/lib/transcript-history";
import type {
  CustomSourceEntry,
  LlmReportKind,
  ModelDescriptor,
  RecentTranscript,
} from "@/lib/types";
import { formatLocalDay } from "./DatePagePicker";
import {
  type ReadingPlace,
  type TranscriptFind,
  TranscriptsView,
} from "./TranscriptsView";
import type { TranscriptNotice } from "./transcripts/TranscriptNotices";
import { useTranscriptActions } from "./transcripts/use-transcript-actions";
import { useTranscriptDays } from "./transcripts/use-transcript-days";
import { useTranscriptEvents } from "./transcripts/use-transcript-events";

/** Kept while the app is open, so the page comes back the way it was left. */
let left: Partial<ReadingPlace> = {};

function rememberPlace(place: ReadingPlace) {
  left = place;
}

export function TranscriptsPanel({
  customSources,
  models,
  selectedModelId,
  autoPlayNext,
  reportBlockers,
  onOpenReports,
  onOpenCapture,
  onOpenSettings,
  onTrashed,
  translation,
  initialSourceFilter,
  initialActiveDay,
  initialFind,
}: {
  customSources?: readonly CustomSourceEntry[];
  models?: readonly Pick<ModelDescriptor, "id" | "display_name" | "status">[];
  selectedModelId?: string;
  autoPlayNext?: boolean;
  reportBlockers?: Readonly<Record<LlmReportKind, string | null>>;
  /** Opens the report of a run, or its progress. */
  onOpenReports?: (runId: string) => void;
  onOpenCapture?: () => void;
  onOpenSettings?: (section: SettingsSection, label?: string) => void;
  /** These transcripts are in the Trash now. */
  onTrashed?: (entries: readonly RecentTranscript[]) => void;
  translation?: TranslationPreferences;
  /** A source to open with; "all" or nothing keeps the last one. */
  initialSourceFilter?: string;
  initialActiveDay?: string | null;
  initialFind?: TranscriptFind;
}) {
  const archive = useTranscriptDays();
  const actions = useTranscriptActions(archive, onOpenReports);
  const visibility = useListVisibility();
  const { days, entriesByDay, refreshDay, refreshDays } = archive;

  const trash = async (entries: readonly RecentTranscript[]) => {
    const removed = await actions.moveToTrash(entries);
    if (removed.size > 0) {
      onTrashed?.(
        entries.filter((entry) => removed.has(entry.transcript_path)),
      );
    }
    return removed;
  };

  useTranscriptEvents({
    onSaved: (recordedAt, audioPath) => {
      const day = transcriptDayFromRecordingReference(recordedAt, audioPath);
      void refreshDay(day);
      // Counting every day is slow, so today is counted only once it exists.
      if (
        day !== formatLocalDay(new Date()) ||
        !days.some((known) => known.day === day)
      ) {
        void refreshDays();
      }
      actions.settleRegeneration(audioPath);
    },
    onFailed: actions.settleRegeneration,
    onDictationEnded: () => void refreshDay(formatLocalDay(new Date())),
  });

  const { visibleByDay, hiddenByDay } = useMemo(() => {
    const visibleByDay = new Map<string, RecentTranscript[]>();
    const hiddenByDay = new Map<string, RecentTranscript[]>();
    for (const [day, entries] of entriesByDay) {
      const { visible, hidden } = projectListItems(
        entries,
        visibility.state,
        (entry) => ({ kind: "transcript", id: entry.transcript_path }),
      );
      visibleByDay.set(day, visible);
      hiddenByDay.set(day, hidden);
    }
    return { visibleByDay, hiddenByDay };
  }, [entriesByDay, visibility.state]);

  const sourceLabels = useMemo(
    () =>
      Object.fromEntries(
        (customSources ?? []).map((source) => [source.id, source.label]),
      ),
    [customSources],
  );

  // The parent builds this object on every render, which would render every row.
  const { enabled, language, model, configured } = translation ?? {};
  const stableTranslation = useMemo<TranslationPreferences | undefined>(
    () =>
      enabled && model !== undefined
        ? {
            enabled,
            language: language ?? null,
            model,
            configured: configured ?? false,
          }
        : undefined,
    [enabled, language, model, configured],
  );

  const linked =
    initialActiveDay ||
    initialFind ||
    (initialSourceFilter && initialSourceFilter !== "all");
  const notices: TranscriptNotice[] = [...actions.notices];
  if (translation?.enabled && language && translation.blockedReason) {
    notices.push({
      id: "translation",
      tone: "error",
      title: t("Translation is on but cannot run"),
      detail: `${translation.blockedReason}.`,
      action: onOpenSettings && {
        label: t("Open settings"),
        onSelect: () => onOpenSettings("integrations"),
      },
    });
  }
  if (visibility.error) {
    notices.push({
      id: "visibility",
      tone: "error",
      title: t("Could not update hidden transcripts"),
      detail: backendText(visibility.error),
      action: {
        label: t("Reload"),
        onSelect: () => void visibility.reload(),
      },
    });
  }
  if (archive.daysError) {
    notices.push({
      id: "days",
      tone: "error",
      title: t("Could not list the days with transcripts"),
      detail: backendText(archive.daysError),
      action: { label: t("Try again"), onSelect: () => void refreshDays() },
    });
  }
  if (archive.reloadingDay) {
    notices.push({
      id: "reload",
      tone: "progress",
      title: t("Reloading {day} from iCloud", { day: archive.reloadingDay }),
    });
  }
  for (const [day, detail] of archive.errorByDay) {
    if (!entriesByDay.has(day)) continue;
    notices.push({
      id: `day-${day}`,
      tone: "error",
      title: t("Could not refresh {day}", { day }),
      detail: backendText(detail),
      action: { label: t("Try again"), onSelect: () => void refreshDay(day) },
    });
  }

  return (
    <TranscriptsView
      days={days}
      visibleByDay={visibleByDay}
      hiddenByDay={hiddenByDay}
      errorByDay={archive.errorByDay}
      reloadingDay={archive.reloadingDay}
      notices={notices}
      translation={stableTranslation}
      sourceLabels={sourceLabels}
      models={models}
      selectedModelId={selectedModelId}
      autoPlayNext={autoPlayNext}
      reportBlockers={reportBlockers}
      exportRunning={actions.exportRunning}
      mergeRunning={actions.mergeRunning}
      trashRunning={actions.trashRunning}
      visibilityBusy={visibility.loading || visibility.mutating}
      visibilityAnnouncement={visibility.announcement}
      initialPlace={
        linked
          ? {
              order: left.order,
              pageSize: left.pageSize,
              source: initialSourceFilter,
              day: initialActiveDay ?? null,
            }
          : left
      }
      initialFind={initialFind}
      onLeave={rememberPlace}
      onOpenDay={archive.openDay}
      onReloadDay={archive.reloadDay}
      onExport={(day) => void actions.exportDays(day)}
      onMergeAudio={(entries) => void actions.mergeAudio(entries)}
      onReport={(entries, kind) => void actions.generateReport(entries, kind)}
      onRegenerate={(entries, modelId, label) =>
        void actions.regenerate(entries, modelId, label)
      }
      onOpenFolder={actions.openFolder}
      onSetHidden={(entries, hidden) =>
        visibility.setTargetsHidden(
          entries.map((entry) => ({
            kind: "transcript",
            id: entry.transcript_path,
          })),
          hidden,
        )
      }
      onTrash={trash}
      onOpenCapture={onOpenCapture}
    />
  );
}
