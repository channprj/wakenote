import { useEffect, useId, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cancelTextTransform, transformText } from "@/lib/tauri-client";
import { textRoute } from "@/lib/text-route";
import type { AppSnapshot } from "@/lib/types";

export function WritingStylePreview({ snapshot }: { snapshot: AppSnapshot }) {
  const id = useId();
  const { settings } = snapshot;
  const route = textRoute(snapshot, "text_transform");
  const translating =
    settings.dictation_translation_enabled &&
    settings.dictation_translation_language !== "auto";
  const active =
    settings.dictation_style !== "off" ||
    settings.dictation_natural_wording ||
    settings.transcription_post_processing_enabled ||
    settings.dictation_post_processing_enabled ||
    translating;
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

  // Everything saved that changes the output; a polled snapshot alone does not.
  const saved = JSON.stringify([
    settings.dictation_style,
    settings.dictation_natural_wording,
    settings.transcription_post_processing_enabled,
    settings.dictation_post_processing_enabled,
    settings.dictation_translation_enabled,
    settings.dictation_translation_language,
    settings.dictation_custom_instructions,
    settings.enhance_prompt_system_prompt,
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

  return (
    <details className="settings-row">
      <summary className="cursor-pointer text-[length:var(--text-label)] leading-[var(--leading-label)] font-medium">
        Try writing style
      </summary>
      <Field orientation="vertical" className="mt-2">
        <FieldDescription id={`${id}-description`}>
          Run preview sends the sample to {route.model || "your model"} (
          {route.providerLabel}) with your saved settings. Provider charges may
          apply. WakeNote won’t type or save the result.
        </FieldDescription>
        <FieldLabel htmlFor={id}>Sample text</FieldLabel>
        <Textarea
          id={id}
          rows={4}
          className="max-h-96 resize-y"
          aria-describedby={`${id}-description`}
          value={text}
          onChange={(event) => {
            reset();
            setText(event.currentTarget.value);
          }}
        />
        {!active || route.blockedReason ? (
          <FieldDescription>
            {!active
              ? "Choose a writing style, or turn on Natural wording, Translate dictation, or automatic editing."
              : `${route.blockedReason}.`}
          </FieldDescription>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={
              busy || !text.trim() || !active || Boolean(route.blockedReason)
            }
            onClick={() => void run()}
          >
            {busy ? <Spinner data-icon="inline-start" /> : null}
            Run preview
          </Button>
          {busy ? (
            <Button size="sm" variant="outline" onClick={reset}>
              Cancel preview
            </Button>
          ) : null}
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <div
          role="status"
          aria-label="Preview result"
          className="wrap-anywhere text-sm whitespace-pre-wrap"
        >
          {busy ? <span className="sr-only">Running preview…</span> : result}
        </div>
      </Field>
    </details>
  );
}
