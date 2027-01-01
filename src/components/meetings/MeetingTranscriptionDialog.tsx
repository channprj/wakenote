import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { ModelSelectGroups } from "@/components/ModelSelectGroups";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { speakerLabels } from "@/lib/model-choice";
import {
  meetingTranscriptionModels,
  modelSupportsMultipleLanguageHints,
} from "@/lib/models";
import {
  DEFAULT_TRANSCRIPTION_LANGUAGE_HINTS,
  TRANSCRIPTION_LANGUAGE_OPTIONS,
} from "@/lib/transcription-languages";
import type {
  MeetingTranscriptionRequest,
  ModelDescriptor,
  TranscriptionLanguage,
} from "@/lib/types";
import { cn } from "@/lib/utils";

export interface MeetingTranscriptionDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  models: ModelDescriptor[];
  initialModelId: string;
  initialLanguage: TranscriptionLanguage;
  initialLanguageHints?: TranscriptionLanguage[];
  /** Replaces the default of the model that is offered first. */
  initialSpeakerLabels?: boolean;
  targetCount: number;
  /** Title of the meeting when there is only one. */
  targetTitle?: string;
  /** Finished parts that a new transcription throws away. */
  savedParts?: number;
  error?: string | null;
  onOpenModelSettings?(): void;
  onSubmit(request: MeetingTranscriptionRequest): Promise<boolean>;
}

export function MeetingTranscriptionDialog({
  open,
  onOpenChange,
  ...form
}: MeetingTranscriptionDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md">
        <TranscriptionForm
          {...form}
          submitting={submitting}
          onCancel={() => onOpenChange(false)}
          onSubmit={async (request) => {
            setSubmitting(true);
            try {
              const started = await form.onSubmit(request);
              if (started) onOpenChange(false);
              return started;
            } finally {
              setSubmitting(false);
            }
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so every opening starts fresh. */
function TranscriptionForm({
  models,
  initialModelId,
  initialLanguage,
  initialLanguageHints = DEFAULT_TRANSCRIPTION_LANGUAGE_HINTS,
  initialSpeakerLabels,
  targetCount,
  targetTitle,
  savedParts = 0,
  error,
  submitting,
  onCancel,
  onOpenModelSettings,
  onSubmit,
}: Omit<MeetingTranscriptionDialogProps, "open" | "onOpenChange"> & {
  submitting: boolean;
  onCancel: () => void;
}) {
  const meetingModels = useMemo(
    () => meetingTranscriptionModels(models),
    [models],
  );
  const [modelId, setModelId] = useState(initialModelId);
  const [language, setLanguage] = useState(initialLanguage);
  const [languageHints, setLanguageHints] = useState(initialLanguageHints);
  const [streaming, setStreaming] = useState(false);
  const [labelChoices, setLabelChoices] = useState<
    Readonly<Record<string, boolean | undefined>>
  >({ [initialModelId]: initialSpeakerLabels });
  const modelFieldId = useId();
  const languageFieldId = useId();

  // A model can disappear while the dialog is open. Its options go with it.
  const chosen = meetingModels.find((model) => model.id === modelId);
  const model =
    chosen ??
    meetingModels.find((candidate) => candidate.id === initialModelId) ??
    meetingModels[0];
  const capabilities = model?.capabilities;
  const streamingOn =
    capabilities?.streaming === "required" ||
    (capabilities?.streaming === "optional" && Boolean(chosen) && streaming);
  const labels = speakerLabels(model);
  const speakerLabelsOn =
    model !== undefined &&
    labels !== null &&
    (labelChoices[model.id] ?? labels.onByDefault);
  const speakerModels = meetingModels
    .filter((candidate) => candidate.capabilities.diarization)
    .map((candidate) => candidate.display_name);
  const severalLanguages =
    model !== undefined && modelSupportsMultipleLanguageHints(model.id);
  const many = targetCount !== 1;

  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle>
          {many
            ? t("Transcribe {count} meetings", { count: targetCount })
            : t("Transcribe meeting")}
        </DialogTitle>
        <DialogDescription className="line-clamp-2 overflow-wrap-anywhere">
          {many
            ? t("They run one after another with the same settings.")
            : targetTitle}
        </DialogDescription>
      </DialogHeader>
      <div className="-mx-1 flex min-w-0 flex-col gap-4 overflow-y-auto px-1 pb-1">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{backendText(error)}</AlertDescription>
          </Alert>
        ) : null}
        {model ? (
          <>
            <Field
              id={modelFieldId}
              label={t("Model")}
              hint={model.offline ? t("Runs on this Mac.") : destination(model)}
            >
              <Select
                value={model.id}
                onValueChange={setModelId}
                disabled={submitting}
              >
                <SelectTrigger id={modelFieldId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <ModelSelectGroups models={meetingModels} />
                </SelectContent>
              </Select>
            </Field>
            <Field
              id={languageFieldId}
              label={t(severalLanguages ? "Expected languages" : "Language")}
              hint={
                severalLanguages
                  ? t("Other languages are still recognized.")
                  : undefined
              }
            >
              {severalLanguages ? (
                <ExpectedLanguages
                  id={languageFieldId}
                  value={languageHints}
                  disabled={submitting}
                  onChange={setLanguageHints}
                />
              ) : (
                <Select
                  value={language}
                  onValueChange={(value) =>
                    setLanguage(value as TranscriptionLanguage)
                  }
                  disabled={submitting}
                >
                  <SelectTrigger id={languageFieldId} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">{t("Auto-detect")}</SelectItem>
                    {TRANSCRIPTION_LANGUAGE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {t(option.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <MoreOptions>
              <Option
                label={t("Speaker labels")}
                description={t(
                  labels?.wholeMeeting
                    ? "Marks who is speaking with a letter. Everyone keeps theirs for the whole meeting, which can be up to 5 hours long."
                    : "Marks who is speaking with a letter. Letters start over in each part of the recording.",
                )}
                checked={speakerLabelsOn}
                disabled={submitting}
                fixed={
                  labels
                    ? null
                    : speakerModels.length > 0
                      ? t("Needs {models}", {
                          models: speakerModels.reduce((list, name) =>
                            t("{list} or {name}", { list, name }),
                          ),
                        })
                      : t("Not available with this model")
                }
                onCheckedChange={(on) =>
                  setLabelChoices((choices) => ({ ...choices, [model.id]: on }))
                }
              />
              <Option
                label={t("Streaming")}
                description={t(
                  "The model sends text while it works instead of after each part.",
                )}
                checked={streamingOn}
                disabled={submitting}
                fixed={
                  capabilities?.streaming === "required"
                    ? t("Always on with this model")
                    : capabilities?.streaming === "optional"
                      ? null
                      : t("Not available with this model")
                }
                onCheckedChange={setStreaming}
              />
            </MoreOptions>
          </>
        ) : (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground prose-text">
              {t(
                "No model can transcribe meetings yet. Download one or add an API key, then come back.",
              )}
            </p>
            {onOpenModelSettings ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onOpenModelSettings}
              >
                {t("Choose a model in Settings")}
              </Button>
            ) : null}
          </div>
        )}
        {savedParts > 0 ? (
          <p className="text-xs text-warning prose-text">
            {t(
              savedParts === 1
                ? "This replaces the part that is already transcribed."
                : "This replaces the {count} parts that are already transcribed.",
              { count: savedParts },
            )}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={submitting}
          onClick={onCancel}
        >
          {t("Cancel")}
        </Button>
        {model ? (
          <Button
            type="button"
            disabled={submitting}
            onClick={() =>
              void onSubmit({
                model_id: model.id,
                language,
                ...(severalLanguages ? { language_hints: languageHints } : {}),
                streaming_enabled: streamingOn,
                speaker_separation_enabled: speakerLabelsOn,
              })
            }
          >
            {submitting ? <Spinner data-icon="inline-start" /> : null}
            {many
              ? t("Start {count} transcriptions", { count: targetCount })
              : t("Start transcription")}
          </Button>
        ) : null}
      </DialogFooter>
    </>
  );
}

/** Where the audio of a cloud model goes. */
function destination(model: ModelDescriptor): string {
  const [provider, rest] = model.display_name.split(" · ");
  return rest
    ? t("Sends the audio to {provider}.", { provider })
    : t("Sends the audio to its provider.");
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function ExpectedLanguages({
  id,
  value,
  disabled,
  onChange,
}: {
  id: string;
  value: TranscriptionLanguage[];
  disabled: boolean;
  onChange: (languages: TranscriptionLanguage[]) => void;
}) {
  const names = TRANSCRIPTION_LANGUAGE_OPTIONS.filter((option) =>
    value.includes(option.value),
  ).map((option) => t(option.label));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          className="w-full min-w-0 justify-between font-normal"
        >
          <span className="truncate">
            {names.join(", ") || t("Auto-detect")}
          </span>
          <ChevronDownIcon className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {TRANSCRIPTION_LANGUAGE_OPTIONS.map((option) => (
          <DropdownMenuCheckboxItem
            key={option.value}
            checked={value.includes(option.value)}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(checked) =>
              onChange(
                checked
                  ? [...value, option.value]
                  : value.filter((language) => language !== option.value),
              )
            }
          >
            {t(option.label)}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onChange([])}>
          {t("Auto-detect")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MoreOptions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((current) => !current)}
        className="-ml-1 flex h-7 items-center gap-1 rounded-md pr-2 pl-0.5 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-focus"
      >
        <ChevronRightIcon
          aria-hidden="true"
          className={cn(
            "size-4 transition-transform duration-180 ease-out-soft",
            open && "rotate-90",
          )}
        />
        {t("More options")}
      </button>
      <div id={contentId} data-open={open} className="disclosure">
        <div inert={!open} className="min-h-0 overflow-hidden">
          <div className="divide-y pt-1">{children}</div>
        </div>
      </div>
    </div>
  );
}

function Option({
  label,
  description,
  checked,
  disabled,
  fixed,
  onCheckedChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  /** Why the choice cannot be changed. It takes the place of the switch. */
  fixed: string | null;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex min-h-12 items-center gap-6 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <p className="text-xs text-muted-foreground prose-text">
          {fixed ?? description}
        </p>
      </div>
      {fixed ? null : (
        <Switch
          aria-label={label}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
        />
      )}
    </div>
  );
}
