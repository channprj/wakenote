import {
  CircleAlertIcon,
  ClockIcon,
  EllipsisIcon,
  FileAudioIcon,
  FolderOpenIcon,
  KeyboardIcon,
  type LucideIcon,
  MicIcon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  RotateCwIcon,
  SkipForwardIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react";
import { type MouseEvent, memo } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { t, translate, useLanguage } from "@/i18n";
import { showInFileManagerLabel } from "@/lib/primary-modifier";
import { activityIssue, activityReason } from "@/lib/activity-attention";
import {
  ACTIVITY_KIND_LABELS,
  ACTIVITY_STATUS_LABELS,
  activityKindForJob,
  canRetry,
  canSkip,
  recordingTime,
} from "@/lib/activity-queue";
import { groupModelsByLocation } from "@/lib/models";
import type { SettingsSection } from "@/lib/navigation";
import { audioPathBasename } from "@/lib/transcript-history";
import type {
  ModelDescriptor,
  QueueActivityKind,
  QueueIssueCode,
  QueueJob,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { ActivityDetails } from "./ActivityDetails";
import { Disclosure } from "./Disclosure";
import { toggleRow } from "./follow-opening";
import type { ActivityRowActions } from "./types";

const KIND_ICONS: Record<QueueActivityKind, LucideIcon> = {
  dictation: KeyboardIcon,
  live_transcription: MicIcon,
  imported_audio: FileAudioIcon,
  other: FileAudioIcon,
};

/** Problems that only a change in Settings ends, and where it is made. */
const SETTINGS_FIXES = {
  authentication: {
    section: "integrations",
    label: "Open Integrations",
    labelFor: "Open Integrations for {file}",
  },
  model: {
    section: "models",
    label: "Open models",
    labelFor: "Open models for {file}",
  },
} as const satisfies Partial<
  Record<
    QueueIssueCode,
    { section: SettingsSection; label: string; labelFor: string }
  >
>;

export interface ActivityRowProps {
  job: QueueJob;
  /** Local day of the recording in words, for lists that mix days. */
  dayText?: string;
  /** File or source name. */
  name: string;
  /** Saved transcript, when it is known without opening the row. */
  text: string | null;
  modelLabel: string;
  /** Label of the setting that ends the problem, when one can be named. */
  setting?: string;
  /** Models this recording can be processed with again. */
  models: ModelDescriptor[];
  selected: boolean;
  /** Something is selected, so every checkbox stays visible. */
  selecting: boolean;
  open: boolean;
  playing: boolean;
  actions: ActivityRowActions;
}

export const ActivityRow = memo(function ActivityRow(props: ActivityRowProps) {
  useLanguage();
  const { job, open, selected, selecting, actions } = props;
  const detailsId = `activity-details-${job.id}`;
  const file = audioPathBasename(job.audio_path);
  const attention = props.dayText !== undefined;
  return (
    <li
      data-job-id={job.id}
      className={cn(
        "-mx-3 rounded-lg transition-colors duration-120",
        selected ? "bg-primary/10" : open && "bg-foreground/4",
      )}
    >
      <div
        className={cn(
          "group/row relative flex items-center gap-3 rounded-lg px-3",
          !selected && "hover:bg-accent",
          attention
            ? "min-h-14 py-2 compact:min-h-7 compact:py-0.5 narrow:flex-wrap narrow:gap-y-1"
            : "min-h-10 compact:min-h-7",
        )}
      >
        <span
          className={cn(
            "grid size-4 shrink-0",
            attention && "mt-0.5 self-start compact:mt-1",
          )}
        >
          <span
            className={cn(
              "col-start-1 row-start-1 grid place-items-center transition-opacity duration-120 group-has-[[data-slot=checkbox]:focus-visible]/row:opacity-0 group-hover/row:opacity-0",
              selecting && "opacity-0",
            )}
          >
            <RowIcon job={job} />
          </span>
          <Checkbox
            aria-label={t("Select {file}", { file })}
            checked={selected}
            onClick={(event) => actions.toggleSelected(job.id, event.shiftKey)}
            className={cn(
              "col-start-1 row-start-1 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100",
              selecting && "opacity-100",
            )}
          />
        </span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? detailsId : undefined}
          data-row-toggle=""
          title={job.audio_path}
          onClick={toggleRow(open, () => actions.toggleOpen(job.id))}
          className="-mx-1.5 -my-1 min-w-0 flex-1 self-stretch rounded-md px-1.5 py-1 text-left outline-none focus-visible:ring-3 focus-visible:ring-focus narrow:basis-4/5"
        >
          {attention ? <AttentionText {...props} /> : <LineText {...props} />}
        </button>
        <RowControls {...props} attention={attention} file={file} />
      </div>
      <Disclosure id={detailsId} open={open}>
        <ActivityDetails {...props} />
      </Disclosure>
    </li>
  );
});

function RowIcon({ job }: { job: QueueJob }) {
  const issue = job.is_read === true ? null : activityIssue(job);
  if (job.status === "running") {
    return <Spinner aria-label={t("Running")} className="text-primary" />;
  }
  if (job.status === "pending") {
    return <ClockIcon aria-hidden="true" className="size-4 text-faint" />;
  }
  if (issue && (job.status === "failed" || job.status === "completed")) {
    return issue.severity === "error" ? (
      <CircleAlertIcon
        role="img"
        aria-label={t("Error")}
        className="size-4 text-destructive"
      />
    ) : (
      <TriangleAlertIcon
        role="img"
        aria-label={t("Warning")}
        className="size-4 text-warning"
      />
    );
  }
  const kind = activityKindForJob(job);
  const Icon = KIND_ICONS[kind];
  return (
    <Icon
      role="img"
      aria-label={t(ACTIVITY_KIND_LABELS[kind])}
      className="size-4 text-faint"
    />
  );
}

/** What went wrong first, then which recording it was. */
function AttentionText({ job, name, dayText, modelLabel }: ActivityRowProps) {
  const reason = activityReason(job);
  const { time } = recordingTime(job);
  return (
    // In compact, one line when both fit; the details wrap under otherwise.
    <span className="contents compact:flex compact:flex-wrap compact:items-baseline compact:justify-between compact:gap-x-4 compact:py-0.5">
      <span className="line-clamp-2 text-sm">
        <span className="font-medium">{reason?.title}.</span>{" "}
        <span className="text-muted-foreground">{reason?.fix}</span>
      </span>
      <span className="mt-0.5 block truncate text-xs text-muted-foreground tabular-nums compact:mt-0">
        {[name, modelLabel, [dayText, time?.slice(0, 5)].join(" ").trim()].join(
          " · ",
        )}
      </span>
    </span>
  );
}

function LineText({
  job,
  name,
  text: saved,
  modelLabel,
  open,
  playing,
}: ActivityRowProps) {
  // The open details show the whole transcript.
  const text = open ? null : saved;
  const time = recordingTime(job).time?.slice(0, 5);
  const status = statusWord(job);
  const active = isActive(job);
  // The icon already tells a capture from dictation, so its words stand alone.
  const kind = t(ACTIVITY_KIND_LABELS[activityKindForJob(job)]);
  const named = !text || name !== kind;
  return (
    <span
      className={cn(
        "flex h-full items-center gap-3",
        active && "narrow:flex-wrap narrow:gap-y-0 narrow:py-1",
      )}
    >
      {active ? null : (
        <time className="w-9 shrink-0 text-xs text-muted-foreground tabular-nums">
          {time ?? "–"}
        </time>
      )}
      <span
        className={cn("min-w-0 flex-1 truncate", active && "narrow:basis-full")}
      >
        {named ? <span className="font-medium">{name}</span> : null}
        {text ? (
          <span className={cn(named && "ml-2 text-muted-foreground")}>
            {text}
          </span>
        ) : active && time ? (
          <span className="ml-2 text-xs text-muted-foreground tabular-nums">
            {time}
          </span>
        ) : null}
      </span>
      {status ? (
        <span
          className={cn(
            "shrink-0 text-xs",
            job.status === "failed"
              ? "text-destructive"
              : job.status === "running"
                ? "text-primary"
                : "text-muted-foreground",
          )}
        >
          {status}
        </span>
      ) : null}
      <span
        className={cn(
          "w-36 shrink-0 truncate text-right text-xs text-muted-foreground max-[900px]:w-28 narrow:hidden",
          // The row's actions take this place while they show.
          !active &&
            "transition-opacity duration-120 group-has-focus-visible/row:opacity-0 group-hover/row:opacity-0 group-has-[[aria-haspopup][aria-expanded=true]]/row:opacity-0",
          !active && playing && "opacity-0",
        )}
      >
        {modelLabel}
      </span>
    </span>
  );
}

/** These clicks remove their row, so the second click of a double click would
 *  land on the recording that takes its place. */
const once = (action: () => void) => (event: MouseEvent) => {
  if (event.detail < 2) action();
};

const isActive = (job: QueueJob) =>
  job.status === "running" || job.status === "pending";

/** Only outcomes other than a plain success need a word. */
function statusWord(job: QueueJob): string | null {
  if (job.status !== "completed") return t(ACTIVITY_STATUS_LABELS[job.status]);
  return activityIssue(job) ? t("Warning") : null;
}

function RowControls({
  job,
  setting,
  models,
  playing,
  actions,
  attention,
  file,
}: ActivityRowProps & { attention: boolean; file: string }) {
  const playable = !job.audio_discarded;
  const active = isActive(job);
  const quiet = !attention && !active;
  const code = attention ? activityIssue(job)?.code : undefined;
  const settingsFix =
    code === "authentication" || code === "model"
      ? SETTINGS_FIXES[code]
      : undefined;
  // Beside a settings button there is only room for the retry that follows it.
  const skipVisible = attention
    ? !(settingsFix && canRetry(job))
    : job.status === "pending";
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-end gap-1",
        active && "w-24",
        quiet && "absolute inset-y-0 right-3",
        // Wide enough for one-line problems, whose times then line up.
        attention && "compact:min-[1200px]:w-56 narrow:w-full",
      )}
    >
      {canSkip(job) && skipVisible ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="columns:-my-0.5 compact:h-target"
          aria-label={t("Skip {file}", { file })}
          onClick={once(() => actions.skip(job.id))}
        >
          {t("Skip")}
        </Button>
      ) : null}
      {settingsFix ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="columns:-my-0.5 compact:h-target"
          aria-label={t(settingsFix.labelFor, { file })}
          onClick={() => actions.openSettings(settingsFix.section, setting)}
        >
          {t(settingsFix.label)}
        </Button>
      ) : null}
      {attention && canRetry(job) ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="columns:-my-0.5 compact:h-target"
          aria-label={t("Retry {file}", { file })}
          onClick={once(() => actions.retry(job.id))}
        >
          {t("Retry")}
        </Button>
      ) : null}
      {job.status === "running" ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="columns:-my-0.5 compact:h-target"
          aria-label={t("Cancel {file}", { file })}
          onClick={() => actions.cancel(job.id)}
        >
          {t("Cancel")}
        </Button>
      ) : null}
      {playable && quiet ? (
        <IconButton
          label={t(playing ? "Pause {file}" : "Play {file}", { file })}
          tooltip={t(playing ? "Pause" : "Play")}
          side="top"
          onClick={() => actions.play(job.id)}
          className={cn(
            "transition-opacity group-has-focus-visible/row:opacity-100 group-hover/row:opacity-100 columns:-my-0.5 compact:size-target narrow:over-text",
            playing ? "text-primary" : "opacity-0",
          )}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </IconButton>
      ) : null}
      <DropdownMenu onOpenChange={(open) => actions.menu(job.id, open)}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t("More actions for {file}", { file })}
            className={cn(
              "transition-opacity group-has-focus-visible/row:opacity-100 group-hover/row:opacity-100 aria-expanded:opacity-100 columns:-my-0.5 compact:size-target",
              quiet && "opacity-0 narrow:over-text",
            )}
          >
            <EllipsisIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {playable ? (
            <DropdownMenuItem onSelect={() => actions.play(job.id)}>
              {playing ? <PauseIcon /> : <PlayIcon />}
              {t(playing ? "Pause" : "Play")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuLabel className="font-normal">
              {t("The audio was not kept")}
            </DropdownMenuLabel>
          )}
          <DropdownMenuItem onSelect={() => actions.reveal(job.audio_path)}>
            <FolderOpenIcon />
            {t(showInFileManagerLabel())}
          </DropdownMenuItem>
          {canRetry(job) && !attention ? (
            <DropdownMenuItem onSelect={() => actions.retry(job.id)}>
              <RotateCwIcon />
              {t("Retry")}
            </DropdownMenuItem>
          ) : null}
          {canRetry(job) && models.length > 0 ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <RefreshCwIcon />
                {t("Transcribe again with")}
              </DropdownMenuSubTrigger>
              <ModelMenu
                models={models}
                onPick={(modelId) => actions.reprocess(job.id, modelId)}
              />
            </DropdownMenuSub>
          ) : null}
          {canSkip(job) && !skipVisible ? (
            <DropdownMenuItem onSelect={() => actions.skip(job.id)}>
              <SkipForwardIcon />
              {t("Skip")}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => actions.trash(job.id)}
          >
            <Trash2Icon />
            {t("Move to Trash…")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}

function ModelMenu({
  models,
  onPick,
}: {
  models: ModelDescriptor[];
  onPick: (modelId: string) => void;
}) {
  return (
    <DropdownMenuSubContent className="max-h-80 w-60 overflow-y-auto">
      {groupModelsByLocation(models).map((group) => (
        <DropdownMenuGroup key={group.kind} aria-label={translate(group.label)}>
          <DropdownMenuLabel>{translate(group.label)}</DropdownMenuLabel>
          {group.models.map((model) => (
            <DropdownMenuItem key={model.id} onSelect={() => onPick(model.id)}>
              <span className="truncate">{model.display_name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      ))}
    </DropdownMenuSubContent>
  );
}
