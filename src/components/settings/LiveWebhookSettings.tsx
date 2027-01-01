import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t, verbatim } from "@/i18n";
import { webhookUrlError } from "@/lib/live-webhook";
import type {
  AppSettings,
  LiveTranscriptionWebhookSettings,
} from "@/lib/types";
import { SettingNotice } from "./SettingNotice";
import {
  SettingRow,
  SettingsDisclosure,
  SettingSegmented,
  SettingsGroup,
  SettingSwitch,
} from "./settings-controls";

const URL_DEBOUNCE_MS = 700;
const SAVE_INTERVAL_MS = 1_000;

function normalized(settings: LiveTranscriptionWebhookSettings) {
  return { ...settings, endpoint_url: settings.endpoint_url.trim() };
}

function sameSettings(
  a: LiveTranscriptionWebhookSettings,
  b: LiveTranscriptionWebhookSettings,
) {
  return (
    a.enabled === b.enabled &&
    a.endpoint_url === b.endpoint_url &&
    a.payload_format === b.payload_format &&
    a.auto_delete_history === b.auto_delete_history
  );
}

export function LiveWebhookSettings({
  settings,
  onSave,
}: {
  settings: LiveTranscriptionWebhookSettings;
  onSave: (patch: Partial<AppSettings>) => void | Promise<void>;
}) {
  const id = useId();
  const [draft, setDraft] = useState(settings);
  const [baseline, setBaseline] = useState(settings);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [composing, setComposing] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const mounted = useRef(false);
  const draftRef = useRef(draft);
  const baselineRef = useRef(baseline);
  const inFlight = useRef<LiveTranscriptionWebhookSettings | null>(null);
  const onSaveRef = useRef(onSave);
  const errorRef = useRef(false);
  const composingRef = useRef(false);
  const urlEditedAt = useRef(-Infinity);
  const lastSaveAt = useRef(-Infinity);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  onSaveRef.current = onSave;
  const dirty = !sameSettings(draft, baseline);
  const urlError = attempted ? webhookUrlError(draft) : null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
      const next = normalized(draftRef.current);
      // App's settings writer serializes these patches, including across page
      // changes. Enqueue the latest valid edit before a new editor can mount.
      // Never re-enqueue the same in-flight value or retry a known failed edit.
      if (
        !composingRef.current &&
        !errorRef.current &&
        !webhookUrlError(next) &&
        !sameSettings(next, inFlight.current ?? baselineRef.current)
      ) {
        void (async () => {
          await onSaveRef.current({ live_transcription_webhook: next });
        })().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (!dirty && !savingRef.current) {
      draftRef.current = settings;
      baselineRef.current = settings;
      setDraft(settings);
      setBaseline(settings);
    }
  }, [settings]);

  function patch(change: Partial<LiveTranscriptionWebhookSettings>) {
    draftRef.current = { ...draftRef.current, ...change };
    if (change.endpoint_url !== undefined) {
      urlEditedAt.current = Date.now();
      setAttempted(false);
    }
    setDraft(draftRef.current);
    errorRef.current = false;
    setSaveError(false);
  }

  async function save() {
    if (savingRef.current) return;
    const submitted = draftRef.current;
    setAttempted(true);
    if (webhookUrlError(submitted)) return;
    const next = normalized(submitted);
    if (sameSettings(next, baselineRef.current)) {
      draftRef.current = next;
      setDraft(next);
      return;
    }
    savingRef.current = true;
    inFlight.current = next;
    lastSaveAt.current = Date.now();
    setSaving(true);
    errorRef.current = false;
    setSaveError(false);
    try {
      await onSaveRef.current({ live_transcription_webhook: next });
      if (!mounted.current) return;
      baselineRef.current = next;
      setBaseline(next);
      // Keep text entered while persistence was in progress. Its own debounce
      // and the save interval determine when the newest draft is sent next.
      if (sameSettings(draftRef.current, submitted)) {
        draftRef.current = next;
        setDraft(next);
        setAttempted(false);
      }
    } catch {
      if (mounted.current) {
        // Don't expose paths or endpoint secrets, and don't endlessly retry an
        // unchanged failed edit. A newer draft still gets its scheduled save.
        errorRef.current = sameSettings(draftRef.current, submitted);
        setSaveError(errorRef.current);
      }
    } finally {
      savingRef.current = false;
      inFlight.current = null;
      if (mounted.current) setSaving(false);
    }
  }

  useEffect(() => {
    if (!dirty || saving || saveError || composing) return;
    const due = Math.max(
      urlEditedAt.current + URL_DEBOUNCE_MS,
      lastSaveAt.current + SAVE_INTERVAL_MS,
    );
    timer.current = setTimeout(
      () => void save(),
      Math.max(0, due - Date.now()),
    );
    return () => clearTimeout(timer.current);
  }, [draft, baseline, saving, saveError, composing]);

  const status = saving
    ? t("Saving…")
    : saveError
      ? t("Not saved")
      : dirty
        ? urlError
          ? t("Waiting for a valid URL")
          : t("Waiting to save…")
        : t("Saves automatically");

  return (
    <SettingsGroup
      title="Webhook"
      description="Sends each finished live transcript to your URL in the background."
      action={
        <p role="status" className="shrink-0 text-xs text-muted-foreground">
          {status}
        </p>
      }
    >
      <SettingSwitch
        label="Enable webhook"
        description="Only transcripts finished after you turn this on are sent."
        checked={draft.enabled}
        onCheckedChange={(enabled) => patch({ enabled })}
      />
      <SettingRow
        label="Endpoint URL"
        htmlFor={id}
        stacked
        description={
          <span id={`${id}-help`}>
            {draft.endpoint_url.trim().toLowerCase().startsWith("http://")
              ? t(
                  "HTTP sends transcripts without encryption. Use HTTPS for anything outside your network.",
                )
              : t(
                  "HTTPS is recommended. HTTP works for servers on your own network.",
                )}
          </span>
        }
      >
        <Input
          id={id}
          type="url"
          placeholder="https://example.com/transcripts"
          autoComplete="off"
          spellCheck={false}
          value={draft.endpoint_url}
          aria-invalid={Boolean(urlError)}
          aria-describedby={`${id}-help${urlError ? ` ${id}-error` : ""}`}
          onChange={(event) =>
            patch({ endpoint_url: event.currentTarget.value })
          }
          onBlur={() => setAttempted(true)}
          onCompositionStart={() => {
            composingRef.current = true;
            setComposing(true);
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
            urlEditedAt.current = Date.now();
            setComposing(false);
          }}
        />
        {urlError ? (
          <p
            id={`${id}-error`}
            role="alert"
            className="mt-1.5 text-xs text-destructive"
          >
            {urlError}
          </p>
        ) : null}
      </SettingRow>
      <SettingSegmented
        label="Payload format"
        value={draft.payload_format}
        options={[
          { value: "text_only", label: "Text only" },
          { value: "json", label: verbatim("JSON") },
        ]}
        onValueChange={(payload_format) => patch({ payload_format })}
        description={
          draft.payload_format === "json"
            ? "The transcript with its details, in the format WakeNote saves. Audio is never sent."
            : "Only the text, with its punctuation and line breaks."
        }
      />
      <SettingSwitch
        label="Automatically delete old webhook history"
        description="Deletes history and saved requests after 24 hours. When off, older history stays on this Mac but does not show in Webhooks."
        checked={draft.auto_delete_history}
        onCheckedChange={(auto_delete_history) =>
          patch({ auto_delete_history })
        }
      />
      {saveError ? (
        <SettingNotice
          tone="danger"
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                errorRef.current = false;
                setSaveError(false);
              }}
            >
              {t("Retry saving")}
            </Button>
          }
        >
          {t("Could not save the webhook. Your changes are kept here.")}
        </SettingNotice>
      ) : null}
      {dirty && !sameSettings(settings, baseline) ? (
        <SettingNotice>
          {t("The webhook was changed somewhere else. What you typed is kept.")}
        </SettingNotice>
      ) : null}
      <SettingsDisclosure
        title="How delivery works"
        description="Retries, duplicates, and what happens when you change the webhook."
      >
        <ul className="flex list-disc flex-col gap-1.5 py-3 pr-4 pl-8 text-xs text-muted-foreground prose-text marker:text-faint">
          <li>
            {t(
              "Each request waits up to 15 seconds and is retried up to 3 times. Delivery and order are not guaranteed.",
            )}
          </li>
          <li>
            {t(
              "Every request has an X-Transcription-Event-Id header, so your server can ignore duplicates.",
            )}
          </li>
          <li>
            {t(
              "Turning the webhook off, or changing its URL or format, cancels unfinished deliveries. Sent transcripts cannot be recalled.",
            )}
          </li>
          <li>
            {t(
              "Requests are saved on this Mac, so you can send them again from Webhooks. Automatic deletion never interrupts a delivery.",
            )}
          </li>
          <li>{t("Changing these settings does not send a test request.")}</li>
        </ul>
      </SettingsDisclosure>
    </SettingsGroup>
  );
}
