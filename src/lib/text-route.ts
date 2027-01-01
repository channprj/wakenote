import { t } from "@/i18n";
import type { AppSnapshot, TextProvider } from "./types";

/** A text feature with its own provider setting; report kinds match by name. */
export type TextUse = "text_transform" | "summary" | "detailed_report";

export interface TextRoute {
  provider: TextProvider;
  providerLabel: string;
  /** Blank when the chat server is selected but not saved. */
  model: string;
  /** Why the selected provider cannot run. Never switches to the other one. */
  blockedReason: string | null;
}

export function textRoute(
  snapshot: Pick<
    AppSnapshot,
    "settings" | "openrouter_key_configured" | "chat_endpoint"
  >,
  use: TextUse,
): TextRoute {
  const { settings, chat_endpoint } = snapshot;
  if (settings[`${use}_provider`] === "custom") {
    return {
      provider: "custom",
      providerLabel: t("chat server"),
      model: chat_endpoint?.model ?? "",
      blockedReason: chat_endpoint
        ? null
        : t("Add an OpenAI-compatible chat server in Settings › Integrations"),
    };
  }
  return {
    provider: "openrouter",
    providerLabel: "OpenRouter",
    model:
      (use === "text_transform" && settings.text_transform_model) ||
      settings.openrouter_model,
    blockedReason: snapshot.openrouter_key_configured
      ? null
      : t("Add an OpenRouter API key in Settings › Integrations"),
  };
}
