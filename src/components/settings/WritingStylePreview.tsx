import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cancelTextTransform, transformText } from "@/lib/tauri-client";
import { textRoute } from "@/lib/text-route";
import type { AppSnapshot } from "@/lib/types";
import { SettingsDisclosure } from "./settings-controls";

/** Runs the saved writing style on a sample, without recording or typing. */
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

  const blocked = !active
    ? "Turn on Auto-process dictation, Natural wording, or Translate dictation, or choose a writing style first."
    : route.blockedReason && `${route.blockedReason}.`;

  return (
    <SettingsDisclosure
      title="Try writing style"
      description="Edits a sample with your saved settings. Nothing is typed or saved."
    >
      <div className="flex flex-col gap-2.5 px-4 py-3">
        <Label htmlFor={id}>Sample text</Label>
        <Textarea
          id={id}
          rows={3}
          className="max-h-96 resize-y"
          placeholder="Um, so let's, uh, meet on Tuesday. No, Wednesday."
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
              `Sends the sample to ${route.model || "your model"} (${route.providerLabel}). Provider charges may apply.`}
          </p>
          {busy ? (
            <Button size="sm" variant="ghost" onClick={reset}>
              Cancel preview
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !text.trim() || Boolean(blocked)}
            onClick={() => void run()}
          >
            {busy ? <Spinner data-icon="inline-start" /> : null}
            Run preview
          </Button>
        </div>
        {active && !settings.dictation_post_processing_enabled ? (
          <p className="text-xs text-muted-foreground prose-text">
            Auto-process dictation is off, so dictation is typed{" "}
            {translating ? "translated but without" : "without"} this editing.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div
          role="status"
          aria-label="Preview result"
          className="border-l-2 border-primary pl-3 text-md prose-text whitespace-pre-wrap empty:hidden"
        >
          {busy ? null : result}
        </div>
      </div>
    </SettingsDisclosure>
  );
}
