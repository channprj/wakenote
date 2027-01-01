import { TriangleAlertIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/hooks/use-app-snapshot";
import { t, type Text, translate, verbatim } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { isComposingKey } from "@/lib/composition";
import {
  CHAT_SERVER,
  joinWords,
  providerUses,
  serverSummary,
  SPEECH_SERVER,
  SPEECH_SERVER_MODEL,
} from "@/lib/model-choice";
import type { AppSnapshot, CustomEndpointStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "./ConfirmDialog";
import { settingId } from "./setting-id";
import { SettingsGroup } from "./settings-controls";
import type { SettingsActions } from "./types";

type FieldName = "baseUrl" | "model" | "apiKey";
type FieldValues = Record<FieldName, string>;

interface ConnectionField {
  name: FieldName;
  label: "API key" | "Base URL" | "Model";
  placeholder: string;
  required?: boolean;
}

interface TranscriptionUse {
  inUse: boolean;
  onUse: () => void;
}

/** Accounts and servers WakeNote can use. A saved key is never shown again. */
export function ProviderConnections({
  snapshot,
  actions,
}: {
  snapshot: AppSnapshot;
  actions: SettingsActions;
}) {
  const keyRow = (
    name: string,
    description: Text,
    connected: boolean,
    onSave: (apiKey: string) => void | Promise<void>,
    onRemove: () => void | Promise<void>,
  ) => (
    <ConnectionRow
      name={name}
      description={translate(description)}
      connected={connected}
      uses={providerUses(snapshot, name)}
      thing="key"
      fields={[
        {
          name: "apiKey",
          label: "API key",
          placeholder: connected
            ? t("New key, replaces the saved one")
            : t("Paste your {name} key", { name }),
          required: true,
        },
      ]}
      onSave={({ apiKey }) => onSave(apiKey)}
      onRemove={onRemove}
    />
  );
  const serverRow = (
    name: string,
    description: Text,
    modelPlaceholder: string,
    saved: CustomEndpointStatus | null,
    onSave: SettingsActions["onSaveCustomEndpoint"],
    onRemove: () => void | Promise<void>,
    transcription?: TranscriptionUse,
  ) => (
    <ConnectionRow
      name={name}
      transcription={transcription}
      description={
        saved
          ? `${serverSummary(saved)} · ${saved.api_key_configured ? t("API key saved") : t("No API key")}`
          : translate(description)
      }
      connected={saved !== null}
      uses={providerUses(snapshot, name)}
      thing="server"
      hint={t("Changing to a different server clears the saved key.")}
      saved={{ baseUrl: saved?.base_url, model: saved?.model }}
      fields={[
        {
          name: "baseUrl",
          label: "Base URL",
          placeholder: "https://api.example.com/v1",
          required: true,
        },
        {
          name: "model",
          label: "Model",
          placeholder: modelPlaceholder,
          required: true,
        },
        {
          name: "apiKey",
          label: "API key",
          placeholder: saved?.api_key_configured
            ? t("Leave blank to keep the saved key")
            : t("Optional"),
        },
      ]}
      onSave={onSave}
      onRemove={onRemove}
    />
  );
  return (
    <SettingsGroup
      title="AI providers"
      description="Keys are kept in WakeNote's private storage on this Mac."
    >
      {keyRow(
        "OpenRouter",
        "Transcription with Qwen3 ASR, text processing, and reports.",
        snapshot.openrouter_key_configured,
        actions.onSaveOpenRouterApiKey,
        actions.onDeleteOpenRouterApiKey,
      )}
      {keyRow(
        "OpenAI",
        "Transcription of recordings and live speech with GPT Transcribe.",
        snapshot.openai_key_configured,
        actions.onSaveOpenAiApiKey,
        actions.onDeleteOpenAiApiKey,
      )}
      {keyRow(
        "Soniox",
        "Transcription of recordings and live speech with Async V6 and Real-time V6.",
        snapshot.soniox_key_configured,
        actions.onSaveSonioxApiKey,
        actions.onDeleteSonioxApiKey,
      )}
      {serverRow(
        SPEECH_SERVER,
        "Transcription on your own server. Audio is sent there.",
        "whisper-1",
        snapshot.custom_endpoint,
        actions.onSaveCustomEndpoint,
        actions.onDeleteCustomEndpoint,
        {
          inUse: snapshot.settings.selected_model === SPEECH_SERVER_MODEL,
          onUse: () => actions.onPatch({ selected_model: SPEECH_SERVER_MODEL }),
        },
      )}
      {serverRow(
        CHAT_SERVER,
        "Text processing and reports on your own server.",
        t("Model ID"),
        snapshot.chat_endpoint,
        actions.onSaveChatEndpoint,
        actions.onDeleteChatEndpoint,
      )}
    </SettingsGroup>
  );
}

function ConnectionRow({
  name,
  description,
  connected,
  uses,
  thing,
  hint,
  saved = {},
  transcription,
  fields,
  onSave,
  onRemove,
}: {
  name: string;
  description: string;
  connected: boolean;
  uses: ReturnType<typeof providerUses>;
  /** What is saved, for "Add key" and "Remove server". */
  thing: "key" | "server";
  hint?: string;
  saved?: Partial<FieldValues>;
  /** For the one connection that is a transcription model of its own. */
  transcription?: TranscriptionUse;
  fields: ConnectionField[];
  onSave: (values: FieldValues) => void | Promise<void>;
  onRemove: () => void | Promise<void>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // An untouched field follows the saved value, so polling never overwrites
  // text being typed.
  const [drafts, setDrafts] = useState<Partial<FieldValues>>({});
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (open) formRef.current?.querySelector("input")?.focus();
  }, [open]);

  const values = Object.fromEntries(
    (["baseUrl", "model", "apiKey"] as const).map((field) => [
      field,
      drafts[field] ?? saved[field] ?? "",
    ]),
  ) as FieldValues;
  const complete = fields.every(
    (field) => !field.required || values[field.name].trim() !== "",
  );

  const close = () => {
    setOpen(false);
    setDrafts({});
    setError(null);
    openRef.current?.focus();
  };
  const perform = async (action: () => void | Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      await action();
      if (mounted.current) close();
    } catch (caught) {
      if (mounted.current) setError(errorMessage(caught));
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  };

  // The two server names have a Korean one; company names stay.
  const shownName = translate(name);
  const featuresAtRisk = [...uses.models, ...uses.text];
  const featureList = (features: readonly Text[]) =>
    joinWords(features.map((feature) => translate(feature)));
  const openLabel = connected
    ? thing === "key"
      ? "Replace key"
      : "Edit"
    : thing === "key"
      ? "Add key"
      : "Set up";
  const openName = {
    "Replace key": "Replace key for {name}",
    Edit: "Edit for {name}",
    "Add key": "Add key for {name}",
    "Set up": "Set up for {name}",
  } as const;

  return (
    <div
      data-setting={settingId(name)}
      className="data-[flash=true]:animate-flash"
    >
      <div className="flex min-h-14 items-center gap-4 px-4 py-2.5 narrow:flex-wrap narrow:gap-y-2">
        <div className="min-w-0 flex-1 narrow:basis-full">
          <h3 className="text-sm font-medium">{shownName}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground prose-text">
            {description}
          </p>
        </div>
        {!connected && uses.models.length > 0 ? (
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-warning">
            <TriangleAlertIcon className="size-3.5" aria-hidden="true" />
            {t("Needed for {features}", {
              features: featureList(uses.models).toLowerCase(),
            })}
          </span>
        ) : connected && transcription && !transcription.inUse ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              transcription.onUse();
              // This button goes away.
              openRef.current?.focus();
            }}
          >
            {t("Use for transcription")}
          </Button>
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground">
            {!connected
              ? t("Not set up")
              : transcription
                ? t("Used for transcription")
                : thing === "key"
                  ? t("Key saved")
                  : t("Server saved")}
          </span>
        )}
        <Button
          ref={openRef}
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-label={t(openName[openLabel], { name: shownName })}
          onClick={() => (open ? close() : setOpen(true))}
        >
          {t(openLabel)}
        </Button>
      </div>
      {open ? (
        <form
          ref={formRef}
          id={id}
          aria-label={shownName}
          // Problems with an address are shown in the form, not in a bubble.
          noValidate
          className="flex animate-row-in flex-col gap-3 px-4 pb-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (complete) void perform(() => onSave(values));
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || isComposingKey(event.nativeEvent))
              return;
            event.stopPropagation();
            if (!pending) close();
          }}
        >
          <div className="grid grid-cols-2 gap-3 narrow:grid-cols-1">
            {fields.map((field) => (
              <label
                key={field.name}
                className={cn(
                  "flex min-w-0 flex-col gap-1 text-xs font-medium",
                  field.name !== "model" &&
                    (fields.length === 1 || field.name === "baseUrl") &&
                    "col-span-full",
                )}
              >
                {t(field.label)}
                <Input
                  type={
                    field.name === "apiKey"
                      ? "password"
                      : field.name === "baseUrl"
                        ? "url"
                        : "text"
                  }
                  aria-label={`${shownName} ${t(field.label)}`}
                  autoComplete="off"
                  spellCheck={false}
                  className="font-normal"
                  value={values[field.name]}
                  disabled={pending}
                  placeholder={field.placeholder}
                  onChange={(event) => {
                    const { value } = event.currentTarget;
                    setDrafts((current) => ({
                      ...current,
                      [field.name]: value,
                    }));
                  }}
                />
              </label>
            ))}
          </div>
          {hint ? (
            <p className="text-xs text-muted-foreground">{hint}</p>
          ) : null}
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={pending || !complete}>
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {pending
                ? t("Saving…")
                : thing === "key"
                  ? t("Save key")
                  : t("Save server")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={close}
            >
              {t("Cancel")}
            </Button>
            {connected ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="ml-auto text-destructive not-disabled:hover:text-destructive"
                disabled={pending}
                onClick={() => setConfirming(true)}
              >
                {thing === "key" ? t("Remove key…") : t("Remove server…")}
              </Button>
            ) : null}
          </div>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="px-4 pb-3 text-sm text-destructive">
          {backendText(error)}
        </p>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={
          thing === "key"
            ? t("Remove the {name} key?", { name: shownName })
            : t("Remove the {name}?", { name: shownName })
        }
        description={verbatim(
          [
            featuresAtRisk.length > 0
              ? t(
                  featuresAtRisk.length === 1 &&
                    !featuresAtRisk[0].endsWith("s")
                    ? "{features} uses it and will stop working."
                    : "{features} use it and will stop working.",
                  { features: featureList(featuresAtRisk) },
                )
              : "",
            thing === "key"
              ? t(
                  "WakeNote cannot show the key again, so keep a copy if you still need it.",
                )
              : t("Its address, model, and key are deleted from this Mac."),
          ]
            .filter(Boolean)
            .join(" "),
        )}
        action={thing === "key" ? "Remove key" : "Remove server"}
        onConfirm={() => void perform(onRemove)}
      />
    </div>
  );
}
