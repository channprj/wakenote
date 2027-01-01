import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { t, translate, verbatim } from "@/i18n";
import { defaultSettings } from "@/lib/app-state";
import { CHAT_SERVER } from "@/lib/model-choice";
import { textRoute, type TextUse } from "@/lib/text-route";
import type { AppSnapshot } from "@/lib/types";
import { LiveWebhookSettings } from "./LiveWebhookSettings";
import { ProviderConnections } from "./ProviderConnections";
import { revealSetting, settingId } from "./setting-id";
import { SettingNotice } from "./SettingNotice";
import { SettingTextInput } from "./SettingTextInput";
import {
  type Label,
  SettingsDisclosure,
  SettingsGroup,
  SettingsStack,
  SettingSelect,
  SettingSlider,
} from "./settings-controls";
import { hasSettingsDrafts, SettingsTextEditor } from "./SettingsTextEditor";
import type { SettingsActions } from "./types";

const TEXT_PROVIDERS = [
  { value: "openrouter", label: verbatim("OpenRouter") },
  { value: "custom", label: "Chat server" },
] as const;

const DEFAULTS = defaultSettings();

export function IntegrationsSettings({
  snapshot,
  actions,
}: {
  snapshot: AppSnapshot;
  actions: SettingsActions;
}) {
  const { settings } = snapshot;
  const savePatch = actions.onSavePatch ?? actions.onPatch;
  const providerSelect = (use: TextUse, label: Label, description?: Label) => {
    const route = textRoute(snapshot, use);
    return (
      <>
        <SettingSelect
          label={label}
          description={
            route.provider === "custom" && route.model
              ? t("Uses {model}.", { model: route.model })
              : route.blockedReason && route.provider === "openrouter"
                ? "Needs an OpenRouter key. Add it above."
                : description
          }
          value={route.provider}
          options={TEXT_PROVIDERS}
          onValueChange={(provider) =>
            void actions.onPatch({ [`${use}_provider`]: provider })
          }
        />
        {route.provider === "custom" && route.blockedReason ? (
          <SettingNotice
            action={
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => revealSetting(document, CHAT_SERVER)}
              >
                {t("Show server")}
              </Button>
            }
          >
            {t("{label} is set to a chat server, but none is set up.", {
              label: translate(label),
            })}
          </SettingNotice>
        ) : null}
      </>
    );
  };
  const usesReportModel =
    settings.summary_provider === "openrouter" ||
    settings.detailed_report_provider === "openrouter" ||
    (settings.text_transform_provider === "openrouter" &&
      !settings.text_transform_model);

  return (
    <SettingsStack>
      <ProviderConnections snapshot={snapshot} actions={actions} />

      <SettingsGroup
        title="Text processing"
        description="Edits, translates, and rewrites text for transcripts, dictation, and subtitles. Text goes to the provider you choose and may cost money."
      >
        {providerSelect("text_transform", "Text processing provider")}
        {settings.text_transform_provider === "openrouter" ? (
          <SettingTextInput
            label="Text processing model"
            description="A fast model shortens the wait before typing. Leave blank to use the report model."
            placeholder={verbatim(settings.openrouter_model)}
            value={settings.text_transform_model}
            allowEmpty
            onSave={(text_transform_model) =>
              savePatch({ text_transform_model })
            }
          />
        ) : null}
      </SettingsGroup>

      <SettingsGroup
        title="Reports"
        description="The provider you choose writes, checks, and revises each report."
      >
        {providerSelect("summary", "Summary provider")}
        {providerSelect("detailed_report", "Detailed report provider")}
        {usesReportModel ? (
          <SettingTextInput
            label="OpenRouter report model"
            value={settings.openrouter_model}
            defaultValue={DEFAULTS.openrouter_model}
            onSave={(openrouter_model) => savePatch({ openrouter_model })}
          />
        ) : null}
        <SettingSlider
          label="Maximum report passes"
          description="Each pass checks the report and improves it. More passes take longer and cost more."
          value={settings.llm_max_iterations}
          min={1}
          max={30}
          onValueChange={(llm_max_iterations) =>
            actions.onPatch({ llm_max_iterations })
          }
        />
        <SettingsDisclosure
          title="Prompts"
          description="The instructions for summaries and detailed reports."
          defaultOpen={hasSettingsDrafts()}
        >
          <PromptRow label="Summary prompt">
            <SettingsTextEditor
              label="Summary prompt"
              description="Can include {{transcripts}}, {{date_range}}, and {{selected_count}}. Used for new summaries."
              value={settings.llm_summary_prompt_template}
              defaultValue={DEFAULTS.llm_summary_prompt_template}
              rows={7}
              onSave={(llm_summary_prompt_template) =>
                savePatch({ llm_summary_prompt_template })
              }
            />
          </PromptRow>
          <PromptRow label="Detailed report prompt">
            <SettingsTextEditor
              label="Detailed report prompt"
              description="Can include {{transcripts}}, {{date_range}}, and {{selected_count}}. Used for new detailed reports."
              value={settings.llm_report_prompt_template}
              defaultValue={DEFAULTS.llm_report_prompt_template}
              rows={9}
              onSave={(llm_report_prompt_template) =>
                savePatch({ llm_report_prompt_template })
              }
            />
          </PromptRow>
        </SettingsDisclosure>
      </SettingsGroup>

      <LiveWebhookSettings
        settings={settings.live_transcription_webhook}
        onSave={savePatch}
      />
    </SettingsStack>
  );
}

/** Lets search find an editor, which brings no side padding of its own. */
function PromptRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      data-setting={settingId(label)}
      className="data-[flash=true]:animate-flash has-[>[data-slot=field]]:px-4 has-[>[data-slot=field]]:py-2"
    >
      {children}
    </div>
  );
}
