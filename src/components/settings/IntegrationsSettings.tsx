import { KeyRoundIcon, Trash2Icon } from "lucide-react";
import { type ComponentProps, useId, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { defaultSettings } from "@/lib/app-state";
import { textRoute, type TextUse } from "@/lib/text-route";
import type { AppSnapshot, CustomEndpointStatus } from "@/lib/types";
import {
  SettingSelect,
  SettingSlider,
  SettingSwitch,
  SettingsCard,
  SettingsGrid,
} from "./settings-controls";
import type { SettingsActions } from "./types";
import { SettingsTextEditor } from "./SettingsTextEditor";

export function IntegrationsSettings({
  snapshot,
  actions,
}: {
  snapshot: AppSnapshot;
  actions: SettingsActions;
}) {
  const { settings } = snapshot;
  const savePatch = actions.onSavePatch ?? actions.onPatch;
  const defaults = defaultSettings();
  const [openRouterApiKey, setOpenRouterApiKey] = useState("");
  const [openAiApiKey, setOpenAiApiKey] = useState("");
  const [sonioxApiKey, setSonioxApiKey] = useState("");
  const textProcessing = textRoute(snapshot, "text_transform");
  const providerSelect = (use: TextUse, label: string) => {
    const route = textRoute(snapshot, use);
    return (
      <>
        <SettingSelect
          label={label}
          description={route.model ? `Model · ${route.model}` : undefined}
          value={route.provider}
          options={TEXT_PROVIDERS}
          onValueChange={(provider) =>
            void actions.onPatch({ [`${use}_provider`]: provider })
          }
        />
        {route.provider === "custom" && route.blockedReason ? (
          <Alert variant="destructive">
            <AlertDescription>
              {label}: {route.blockedReason}.
            </AlertDescription>
          </Alert>
        ) : null}
      </>
    );
  };

  return (
    <SettingsGrid maxColumns={2}>
      <SettingsCard
        title="External AI API keys"
        description="Manage cloud transcription and report credentials in one place. Keys stay in WakeNote's private app-data secret store."
      >
        <ApiCredentialRow
          provider="OpenRouter"
          description="Qwen3 ASR transcription, plus text processing and reports set to OpenRouter."
          value={openRouterApiKey}
          configured={snapshot.openrouter_key_configured}
          onChange={setOpenRouterApiKey}
          onSave={async () => {
            await actions.onSaveOpenRouterApiKey(openRouterApiKey);
            setOpenRouterApiKey("");
          }}
          onDelete={actions.onDeleteOpenRouterApiKey}
        />
        <ApiCredentialRow
          provider="OpenAI"
          description="GPT Transcribe file and real-time speech recognition."
          value={openAiApiKey}
          configured={snapshot.openai_key_configured}
          onChange={setOpenAiApiKey}
          onSave={async () => {
            await actions.onSaveOpenAiApiKey(openAiApiKey);
            setOpenAiApiKey("");
          }}
          onDelete={actions.onDeleteOpenAiApiKey}
        />
        <ApiCredentialRow
          provider="Soniox"
          description="Async V6 and Real-time V6 speech recognition."
          value={sonioxApiKey}
          configured={snapshot.soniox_key_configured}
          onChange={setSonioxApiKey}
          onSave={async () => {
            await actions.onSaveSonioxApiKey(sonioxApiKey);
            setSonioxApiKey("");
          }}
          onDelete={actions.onDeleteSonioxApiKey}
        />
        <CustomEndpointRow
          label="OpenAI-compatible endpoint"
          description="Audio is sent to this server for transcription. Text processing and reports have their own provider settings. Changing to a different server clears the saved key."
          baseUrlPlaceholder="https://api.example.com/v1"
          modelPlaceholder="whisper-1"
          saved={snapshot.custom_endpoint}
          onSave={actions.onSaveCustomEndpoint}
          onDelete={actions.onDeleteCustomEndpoint}
        />
        <CustomEndpointRow
          label="OpenAI-compatible chat server"
          description="Use this model for text processing or reports by choosing Chat server. Enter a base URL or the full /chat/completions URL. Changing servers clears the saved key."
          baseUrlPlaceholder="https://api.example.com/v1"
          modelPlaceholder="Model ID"
          saved={snapshot.chat_endpoint}
          onSave={actions.onSaveChatEndpoint}
          onDelete={actions.onDeleteChatEndpoint}
        />
      </SettingsCard>

      <SettingsCard
        title="Transcript post-processing"
        description="Choose a model for dictation writing styles, translation, subtitles, and Enhanced Prompt. These features send text when enabled."
      >
        {providerSelect("text_transform", "Text processing provider")}
        <SettingSwitch
          label="Auto-process transcriptions"
          description={`Edit new transcripts with your saved writing style. Text is sent to ${textProcessing.providerLabel}; charges may apply. The original is kept, and used if editing fails.`}
          checked={settings.transcription_post_processing_enabled}
          onCheckedChange={(transcription_post_processing_enabled) =>
            void actions.onPatch({ transcription_post_processing_enabled })
          }
        />
        <SettingSwitch
          label="Auto-process dictation"
          description={`Edit dictation with your saved writing style before typing. Text is sent to ${textProcessing.providerLabel}; charges may apply. The original is kept, and typed if editing fails unless translation is on.`}
          checked={settings.dictation_post_processing_enabled}
          onCheckedChange={(dictation_post_processing_enabled) =>
            void actions.onPatch({ dictation_post_processing_enabled })
          }
        />
        <p className="settings-row text-sm text-muted-foreground">
          Both use the style saved in Dictation › Writing style, including
          Custom and Natural wording. With no style or Natural wording, they use
          Clean up.
        </p>
        {/* The chat server case is already reported under the provider. */}
        {(settings.transcription_post_processing_enabled ||
          settings.dictation_post_processing_enabled) &&
          textProcessing.provider === "openrouter" &&
          textProcessing.blockedReason && (
            <Alert variant="destructive">
              <AlertDescription>
                Automatic editing is on but cannot run.{" "}
                {textProcessing.blockedReason}.
              </AlertDescription>
            </Alert>
          )}
        {settings.text_transform_provider === "openrouter" && (
          <SettingsTextEditor
            label="Translation & prompt model"
            multiline={false}
            allowEmpty
            description={`Leave blank to use the OpenRouter report model (${settings.openrouter_model}). A fast model reduces the wait before typing.`}
            value={settings.text_transform_model}
            defaultValue=""
            onSave={(text_transform_model) => savePatch({ text_transform_model })}
          />
        )}
      </SettingsCard>
      <SettingsCard
        title="Reports"
        description="Choose a provider for each report type. It handles drafting, evaluation, and revisions."
      >
        {providerSelect("summary", "Summary provider")}
        {providerSelect("detailed_report", "Detailed report provider")}
        {(settings.summary_provider === "openrouter" ||
          settings.detailed_report_provider === "openrouter" ||
          (settings.text_transform_provider === "openrouter" &&
            !settings.text_transform_model)) && (
          <SettingsTextEditor
            label="OpenRouter Model"
            multiline={false}
            value={settings.openrouter_model}
            defaultValue={defaults.openrouter_model}
            onSave={(openrouter_model) => savePatch({ openrouter_model })}
          />
        )}
        <SettingSlider
          label="Maximum agent iterations"
          value={settings.llm_max_iterations}
          min={1}
          max={30}
          onValueChange={(llm_max_iterations) =>
            actions.onPatch({ llm_max_iterations })
          }
        />
        <SettingsTextEditor
          label="Summary Prompt Template"
          description="Available variables: {{transcripts}}, {{date_range}}, {{selected_count}}. Save applies this prompt to new summaries."
          value={settings.llm_summary_prompt_template}
          defaultValue={defaults.llm_summary_prompt_template}
          rows={7}
          onSave={(llm_summary_prompt_template) =>
            savePatch({ llm_summary_prompt_template })
          }
        />
        <SettingsTextEditor
          label="Detailed Report Prompt Template"
          description="Available variables: {{transcripts}}, {{date_range}}, {{selected_count}}. Save applies this prompt to new reports."
          value={settings.llm_report_prompt_template}
          defaultValue={defaults.llm_report_prompt_template}
          rows={9}
          onSave={(llm_report_prompt_template) =>
            savePatch({ llm_report_prompt_template })
          }
        />
      </SettingsCard>
    </SettingsGrid>
  );
}

function useCredentialAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  async function perform(action: () => void | Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  return { pending, error, perform };
}

function ApiCredentialRow({
  provider,
  description,
  value,
  configured,
  onChange,
  onSave,
  onDelete,
}: {
  provider: "OpenRouter" | "OpenAI" | "Soniox";
  description: string;
  value: string;
  configured: boolean;
  onChange: (value: string) => void;
  onSave: () => void | Promise<void>;
  onDelete: () => void | Promise<void>;
}) {
  const { pending, error, perform } = useCredentialAction();
  return (
    <Field orientation="responsive" className="settings-row">
      <FieldContent>
        <FieldLabel>{provider}</FieldLabel>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      <div className="settings-inline-control">
        <Input
          type="password"
          autoComplete="off"
          aria-label={`${provider} API Key`}
          value={value}
          disabled={pending}
          placeholder={
            configured
              ? "Enter a new key to replace the saved key"
              : `${provider} API key`
          }
          onChange={(event) => onChange(event.currentTarget.value)}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending || !value.trim()}
          onClick={() => void perform(onSave)}
        >
          <KeyRoundIcon data-icon="inline-start" />
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending || !configured}
          onClick={() => void perform(onDelete)}
        >
          <Trash2Icon data-icon="inline-start" />
          Delete
        </Button>
      </div>
      <StatusBadge tone={configured ? "success" : "warning"}>
        {configured ? "API key saved" : "API key missing"}
      </StatusBadge>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </Field>
  );
}

const TEXT_PROVIDERS = [
  { value: "openrouter", label: "OpenRouter" },
  { value: "custom", label: "Chat server" },
] as const;

function CustomEndpointRow({
  label,
  description,
  baseUrlPlaceholder,
  modelPlaceholder,
  saved,
  onSave,
  onDelete,
}: {
  label: string;
  description: string;
  baseUrlPlaceholder: string;
  modelPlaceholder: string;
  saved: CustomEndpointStatus | null;
  onSave: SettingsActions["onSaveCustomEndpoint"];
  onDelete: () => void | Promise<void>;
}) {
  // null means untouched: the field follows the saved value, so snapshot
  // polling never overwrites text being edited.
  const [baseUrlDraft, setBaseUrlDraft] = useState<string | null>(null);
  const [modelDraft, setModelDraft] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState("");
  const { pending, error, perform } = useCredentialAction();
  const baseUrl = baseUrlDraft ?? saved?.base_url ?? "";
  const model = modelDraft ?? saved?.model ?? "";
  const resetDrafts = () => {
    setBaseUrlDraft(null);
    setModelDraft(null);
    setApiKey("");
  };
  return (
    <Field className="settings-row">
      <FieldTitle>{label}</FieldTitle>
      <FieldDescription>{description}</FieldDescription>
      <EndpointInput
        endpoint={label}
        label="Base URL"
        type="url"
        value={baseUrl}
        disabled={pending}
        placeholder={baseUrlPlaceholder}
        onChange={(event) => setBaseUrlDraft(event.currentTarget.value)}
      />
      <EndpointInput
        endpoint={label}
        label="Model"
        value={model}
        disabled={pending}
        placeholder={modelPlaceholder}
        onChange={(event) => setModelDraft(event.currentTarget.value)}
      />
      <EndpointInput
        endpoint={label}
        label="API key"
        type="password"
        value={apiKey}
        disabled={pending}
        placeholder={
          saved?.api_key_configured
            ? "Leave blank to keep the saved key"
            : "Optional"
        }
        onChange={(event) => setApiKey(event.currentTarget.value)}
      />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending || !baseUrl.trim() || !model.trim()}
          onClick={() =>
            void perform(async () => {
              await onSave({ baseUrl, model, apiKey });
              resetDrafts();
            })
          }
        >
          <KeyRoundIcon data-icon="inline-start" />
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending || !saved}
          onClick={() =>
            void perform(async () => {
              await onDelete();
              resetDrafts();
            })
          }
        >
          <Trash2Icon data-icon="inline-start" />
          Delete
        </Button>
        <StatusBadge tone={saved ? "success" : "warning"}>
          {saved
            ? `Endpoint saved · ${saved.api_key_configured ? "API key saved" : "no API key"}`
            : "Endpoint not set"}
        </StatusBadge>
      </div>
    </Field>
  );
}

function EndpointInput({
  endpoint,
  label,
  ...props
}: { endpoint: string; label: string } & ComponentProps<typeof Input>) {
  const id = useId();
  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        autoComplete="off"
        spellCheck={false}
        aria-label={`${endpoint} ${label}`}
        {...props}
      />
    </Field>
  );
}
