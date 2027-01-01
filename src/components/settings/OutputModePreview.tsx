import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t, translate } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { cancelTextTransform, transformText } from "@/lib/tauri-client";
import {
  AS_SPOKEN_MODE,
  effectivePrompt,
  findMode,
  modeName,
  outputModes,
} from "@/lib/output-modes";
import { textRoute } from "@/lib/text-route";
import type { AppSnapshot } from "@/lib/types";
import { SettingsDisclosure } from "./settings-controls";

/** Runs one mode on a sample, without recording or typing. */
export function OutputModePreview({ snapshot }: { snapshot: AppSnapshot }) {
  const id = useId();
  const { settings } = snapshot;
  const route = textRoute(snapshot, "text_transform");
  const translating =
    settings.dictation_translation_enabled &&
    settings.dictation_translation_language !== "auto";
  // Follows the selected mode until another one is picked here.
  const [picked, setPicked] = useState<string | null>(null);
  const modes = outputModes(settings);
  const selected = findMode(settings, settings.dictation_mode);
  const mode = modes.find((other) => other.id === picked) ?? selected;
  const instructions = effectivePrompt(mode);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const requestRef = useRef<string | null>(null);

  function reset() {
    const requestId = requestRef.current;
    requestRef.current = null;
    if (requestId) void cancelTextTransform(requestId).catch(() => {});
    setBusy(false);
    setResult("");
    setError("");
  }

  // Everything that changes the output; a polled snapshot alone does not.
  const saved = JSON.stringify([
    mode.id,
    instructions,
    settings.dictation_natural_wording,
    settings.dictation_translation_enabled,
    settings.dictation_translation_language,
    settings.dictionary_enabled && settings.dictionary,
    route,
    snapshot.chat_endpoint?.base_url,
  ]);
  useEffect(() => reset, [saved]);

  async function run() {
    reset();
    const requestId = crypto.randomUUID();
    requestRef.current = requestId;
    setBusy(true);
    try {
      const response = await transformText(requestId, {
        kind: "dictation",
        text,
        target_language: null,
        mode: mode.id,
      });
      if (requestRef.current === requestId) setResult(response.text);
    } catch (caught) {
      if (requestRef.current === requestId) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    }
    if (requestRef.current === requestId) {
      requestRef.current = null;
      setBusy(false);
    }
  }

  const blocked =
    mode.id === AS_SPOKEN_MODE && !translating
      ? t(
          "As spoken types your words without AI, so there is nothing to try. Pick another mode, or turn on Translate dictation.",
        )
      : mode.id !== AS_SPOKEN_MODE && !instructions
        ? t(
            "This mode has no instructions yet. Add them with Edit in its menu.",
          )
        : route.blockedReason && `${translate(route.blockedReason)}.`;

  return (
    <SettingsDisclosure
      title="Try a mode"
      description="Rewrites a sample in the mode you pick. Nothing is typed or saved."
    >
      <div className="flex flex-col gap-2.5 px-4 py-3">
        <div className="flex items-center gap-3">
          <Label htmlFor={`${id}-mode`}>{t("Mode")}</Label>
          <Select
            value={mode.id}
            onValueChange={(next) => {
              reset();
              setPicked(next);
            }}
          >
            <SelectTrigger id={`${id}-mode`} className="max-w-full min-w-40 sm:min-w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-w-96">
              {modes.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  <span className="truncate">{modeName(option)}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Label htmlFor={id}>{t("Sample text")}</Label>
        <Textarea
          id={id}
          rows={3}
          className="max-h-96 resize-y"
          placeholder={t("Um, so let's, uh, meet on Tuesday. No, Wednesday.")}
          aria-describedby={`${id}-description`}
          value={text}
          onChange={(event) => {
            reset();
            setText(event.currentTarget.value);
          }}
        />
        <div className="flex items-center gap-3">
          <p
            id={`${id}-description`}
            className="min-w-0 flex-1 text-xs text-muted-foreground prose-text"
          >
            {blocked ||
              (route.model
                ? t(
                    "Sends the sample to {model} ({provider}). Provider charges may apply.",
                    {
                      model: route.model,
                      provider: translate(route.providerLabel),
                    },
                  )
                : t(
                    "Sends the sample to your model ({provider}). Provider charges may apply.",
                    { provider: translate(route.providerLabel) },
                  ))}
          </p>
          {busy ? (
            <Button size="sm" variant="ghost" onClick={reset}>
              {t("Cancel preview")}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !text.trim() || Boolean(blocked)}
            onClick={() => void run()}
          >
            {busy ? <Spinner data-icon="inline-start" /> : null}
            {t("Run preview")}
          </Button>
        </div>
        {mode.id !== selected.id ? (
          <p className="text-xs text-muted-foreground prose-text">
            {t("Dictation uses {mode}, not this mode.", {
              mode: modeName(selected),
            })}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {backendText(error)}
          </p>
        ) : null}
        <div
          role="status"
          aria-label={t("Preview result")}
          className="border-l-2 border-primary pl-3 text-md prose-text whitespace-pre-wrap empty:hidden"
        >
          {busy ? null : result}
        </div>
      </div>
    </SettingsDisclosure>
  );
}
