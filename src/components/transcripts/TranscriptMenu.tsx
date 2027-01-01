import {
  BookTextIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  FileAudioIcon,
  FileTextIcon,
  FolderOpenIcon,
  ListIcon,
  type LucideIcon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  SpellCheckIcon,
  Trash2Icon,
} from "lucide-react";
import { createContext, useContext } from "react";
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { t } from "@/i18n";
import { showInFileManagerLabel } from "@/lib/primary-modifier";
import { eligibleAudioMergeEntries } from "@/lib/audio-merge";
import type { LlmReportKind, RecentTranscript } from "@/lib/types";

type Entries = readonly RecentTranscript[];

/** What the menus of rows and of the selection can do, shared through context. */
export interface TranscriptCommands {
  hiddenList: boolean;
  models: readonly { id: string; label: string }[];
  /** Why a report cannot start, or null when it can. */
  reportBlocker: (kind: LlmReportKind) => string | null;
  mergeBlocker: string | null;
  trashBlocker: string | null;
  visibilityBlocker: string | null;
  /** The whole selection when the row is part of it, else only the row. */
  targetsFor: (entry: RecentTranscript) => Entries;
  playingPath: string | null;
  onPlay: (entry: RecentTranscript) => void;
  onCopy: (entries: Entries, format: "text" | "lines") => void;
  onOpenFolder: (entry: RecentTranscript) => void;
  onRegenerate: (entries: Entries, modelId: string) => void;
  /** Teaches the Dictionary the word that was selected; null leaves it out. */
  onCorrectWord: (() => void) | null;
  onMergeAudio: (entries: Entries) => void;
  onReport: (entries: Entries, kind: LlmReportKind) => void;
  onSetHidden: (entries: Entries) => void;
  onTrash: (entries: Entries) => void;
}

export const TranscriptCommandsContext =
  createContext<TranscriptCommands | null>(null);

export const DROPDOWN_PARTS = {
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
};

export const CONTEXT_PARTS = {
  Item: ContextMenuItem,
  Separator: ContextMenuSeparator,
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent,
} satisfies Record<keyof typeof DROPDOWN_PARTS, unknown>;

type MenuParts = typeof DROPDOWN_PARTS | typeof CONTEXT_PARTS;

/** Menu item that says why it is unavailable instead of only fading. */
export function MenuAction({
  parts: { Item },
  icon: Icon,
  label,
  blocker = null,
  destructive = false,
  onSelect,
}: {
  parts: MenuParts;
  icon: LucideIcon;
  label: string;
  blocker?: string | null;
  destructive?: boolean;
  onSelect: () => void;
}) {
  return (
    <Item
      disabled={blocker !== null}
      variant={destructive ? "destructive" : "default"}
      className="items-start data-disabled:opacity-100 data-disabled:text-muted-foreground"
      onSelect={onSelect}
    >
      <Icon aria-hidden="true" className="mt-0.5" />
      <span className="grid min-w-0">
        {label}
        {blocker ? (
          <span className="text-xs text-pretty">{blocker}</span>
        ) : null}
      </span>
    </Item>
  );
}

/** Menu of one row, or of every selected row when that row is selected. */
export function RowMenuItems({
  entry,
  parts,
}: {
  entry: RecentTranscript;
  parts: MenuParts;
}) {
  const commands = useContext(TranscriptCommandsContext);
  if (!commands) return null;
  const targets = commands.targetsFor(entry);
  if (targets.length > 1) {
    return (
      <>
        <MenuAction
          parts={parts}
          icon={CopyIcon}
          label={t("Copy {count} transcripts", { count: targets.length })}
          onSelect={() => commands.onCopy(targets, "lines")}
        />
        <parts.Separator />
        <ProcessItems targets={targets} parts={parts} />
        <parts.Separator />
        <ListItems targets={targets} parts={parts} />
      </>
    );
  }
  const playing = commands.playingPath === entry.transcript_path;
  return (
    <>
      <MenuAction
        parts={parts}
        icon={playing ? PauseIcon : PlayIcon}
        label={t(playing ? "Pause" : "Play")}
        blocker={entry.audio_path ? null : t("No recording file")}
        onSelect={() => commands.onPlay(entry)}
      />
      <MenuAction
        parts={parts}
        icon={CopyIcon}
        label={t("Copy text")}
        onSelect={() => commands.onCopy(targets, "text")}
      />
      <MenuAction
        parts={parts}
        icon={ListIcon}
        label={t("Copy with time and source")}
        onSelect={() => commands.onCopy(targets, "lines")}
      />
      <MenuAction
        parts={parts}
        icon={FolderOpenIcon}
        label={t(showInFileManagerLabel())}
        onSelect={() => commands.onOpenFolder(entry)}
      />
      <parts.Separator />
      <ProcessItems targets={targets} parts={parts} />
      {commands.onCorrectWord ? (
        <MenuAction
          parts={parts}
          icon={SpellCheckIcon}
          label={t("Correct a word…")}
          onSelect={commands.onCorrectWord}
        />
      ) : null}
      <parts.Separator />
      <ListItems targets={targets} parts={parts} />
    </>
  );
}

/** Work that produces something new from the targets. */
export function ProcessItems({
  targets,
  parts,
  dayWide = false,
}: {
  targets: Entries;
  parts: MenuParts;
  /** The targets are everything shown; running them all again is left out. */
  dayWide?: boolean;
}) {
  const commands = useContext(TranscriptCommandsContext);
  if (!commands) return null;
  const mergeable = eligibleAudioMergeEntries(targets);
  return (
    <>
      <MenuAction
        parts={parts}
        icon={FileTextIcon}
        label={t("Summarize")}
        blocker={commands.reportBlocker("summary")}
        onSelect={() => commands.onReport(targets, "summary")}
      />
      <MenuAction
        parts={parts}
        icon={BookTextIcon}
        label={t("Create detailed report")}
        blocker={commands.reportBlocker("detailed_report")}
        onSelect={() => commands.onReport(targets, "detailed_report")}
      />
      {mergeable.length > 0 ? (
        <MenuAction
          parts={parts}
          icon={FileAudioIcon}
          label={t("Merge audio of {count} recordings", {
            count: mergeable.length,
          })}
          blocker={commands.mergeBlocker}
          onSelect={() => commands.onMergeAudio(mergeable)}
        />
      ) : null}
      {!dayWide &&
      commands.models.length > 0 &&
      targets.some((entry) => entry.audio_path) ? (
        <parts.Sub>
          <parts.SubTrigger>
            <RefreshCwIcon aria-hidden="true" />
            {t("Transcribe again with")}
          </parts.SubTrigger>
          <parts.SubContent className="max-w-72">
            {commands.models.map((model) => (
              <parts.Item
                key={model.id}
                onSelect={() => commands.onRegenerate(targets, model.id)}
              >
                {model.label}
              </parts.Item>
            ))}
          </parts.SubContent>
        </parts.Sub>
      ) : null}
    </>
  );
}

function ListItems({ targets, parts }: { targets: Entries; parts: MenuParts }) {
  const commands = useContext(TranscriptCommandsContext);
  if (!commands) return null;
  return (
    <>
      <MenuAction
        parts={parts}
        icon={commands.hiddenList ? EyeIcon : EyeOffIcon}
        label={t(commands.hiddenList ? "Restore to list" : "Hide from list")}
        blocker={commands.visibilityBlocker}
        onSelect={() => commands.onSetHidden(targets)}
      />
      <MenuAction
        parts={parts}
        icon={Trash2Icon}
        label={t("Move to Trash…")}
        destructive
        blocker={commands.trashBlocker}
        onSelect={() => commands.onTrash(targets)}
      />
    </>
  );
}
