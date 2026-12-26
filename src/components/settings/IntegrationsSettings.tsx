import { KeyRoundIcon, Trash2Icon } from "lucide-react";
import { type ComponentProps, useId, useRef, useState } from "react";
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
import type { AppSnapshot, CustomEndpointStatus } from "@/lib/types";
import { SettingSlider, SettingsCard, SettingsGrid } from "./settings-controls";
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

  return (
    <SettingsGrid maxColumns={2}>
      <SettingsCard
        title="External AI API keys"
        description="Manage cloud transcription and report credentials in one place. Keys stay in WakeNote's private app-data secret store."
      >
        <ApiCredentialRow
          provider="OpenRouter"
          description="Qwen3 ASR transcription and AI report generation."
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
          saved={snapshot.custom_endpoint}
          onSave={actions.onSaveCustomEndpoint}
          onDelete={actions.onDeleteCustomEndpoint}
        />
      </SettingsCard>

      <SettingsCard
        title="Translation & prompt processing"
        description="Dictation writing styles, translation, and Enhanced Prompt use OpenRouter. Only text is sent; these features are off until enabled in their settings."
      >
        <SettingsTextEditor
          label="Translation & prompt model"
          multiline={false}
          allowEmpty
          description={`Leave blank to use the report model (${settings.openrouter_model}). Enter any compatible OpenRouter model ID. A fast model types Dictation sooner.`}
          value={settings.text_transform_model}
          defaultValue=""
          onSave={(text_transform_model) => savePatch({ text_transform_model })}
        />
      </SettingsCard>
      <SettingsCard
        title="OpenRouter reports"
        description="Configure the model and prompts used for transcript summaries and detailed reports."
      >
        <SettingsTextEditor
          label="OpenRouter Model"
          multiline={false}
          value={settings.openrouter_model}
          defaultValue={defaults.openrouter_model}
          onSave={(openrouter_model) => savePatch({ openrouter_model })}
        />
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

const ENDPOINT_LABEL = "OpenAI-compatible endpoint";

function CustomEndpointRow({
  saved,
  onSave,
  onDelete,
}: {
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
      <FieldTitle>{ENDPOINT_LABEL}</FieldTitle>
      <FieldDescription>
        Audio is sent to this server for transcription. Reports and translation
        still use OpenRouter. Changing to a different server clears the saved
        key.
      </FieldDescription>
      <EndpointInput
        label="Base URL"
        type="url"
        value={baseUrl}
        disabled={pending}
        placeholder="https://api.example.com/v1"
        onChange={(event) => setBaseUrlDraft(event.currentTarget.value)}
      />
      <EndpointInput
        label="Model"
        value={model}
        disabled={pending}
        placeholder="whisper-1"
        onChange={(event) => setModelDraft(event.currentTarget.value)}
      />
      <EndpointInput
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
  label,
  ...props
}: { label: string } & ComponentProps<typeof Input>) {
  const id = useId();
  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        autoComplete="off"
        spellCheck={false}
        aria-label={`${ENDPOINT_LABEL} ${label}`}
        {...props}
      />
    </Field>
  );
}
