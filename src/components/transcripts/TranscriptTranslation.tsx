import { LanguagesIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { t, translate } from "@/i18n";
import { backendText } from "@/i18n/backend";
import {
  requestTranslation,
  type TranslationPreferences,
} from "@/lib/text-translation";
import { cn } from "@/lib/utils";
import { TRANSLATION_LANGUAGES } from "../settings/TranslationControls";

/**
 * Translation of one transcript, set as the second line of its row's grid. It
 * is requested when the row is about to be on screen, because every request
 * may cost money.
 */
export function TranscriptTranslation({
  text,
  preferences,
}: {
  text: string;
  preferences: TranslationPreferences;
}) {
  const { enabled, language, model, configured } = preferences;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    key: string;
    text?: string;
    error?: string;
  } | null>(null);
  const key = JSON.stringify([text, language, model]);
  const canTranslate =
    enabled &&
    configured &&
    language !== null &&
    language !== "auto" &&
    text.trim() !== "";
  const { ref, near } = useNearScreen(canTranslate);
  const current = state?.key === key ? state : null;

  useEffect(() => {
    if (!canTranslate || !near) return;
    let disposed = false;
    setState(null);
    const request = requestTranslation(text, language, model);
    request.promise.then(
      (result) => {
        if (!disposed) setState({ key, text: result.text });
      },
      (error) => {
        if (disposed) return;
        const message = error instanceof Error ? error.message : String(error);
        setState({ key, error: message });
      },
    );
    return () => {
      disposed = true;
      request.cancel();
    };
  }, [key, text, canTranslate, language, model, near, attempt]);

  if (!canTranslate) return null;
  const languageName = translate(
    TRANSLATION_LANGUAGES.find((item) => item.value === language)?.label ??
      language,
  );
  const heading = t("{language} translation", { language: languageName });
  return (
    <>
      <span
        title={heading}
        className="flex h-6.5 items-center justify-self-end pr-3 text-muted-foreground compact:h-5"
      >
        <LanguagesIcon
          aria-hidden="true"
          className={cn("size-3.5", !current && "animate-pulse")}
        />
        <span className="sr-only">{heading}</span>
      </span>
      <div ref={ref} className="min-w-0 text-muted-foreground">
        {current?.text ? (
          <p
            lang={language}
            className="cursor-text whitespace-pre-wrap prose-text select-text"
          >
            {current.text}
          </p>
        ) : current?.error ? (
          <p className="flex min-h-6.5 flex-wrap items-center gap-x-2 text-xs compact:min-h-5">
            <span className="overflow-wrap-anywhere">
              {t("Could not translate. {error}", {
                error: backendText(current.error),
              })}
            </span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="-my-0.5 text-foreground"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t("Retry translation")}
            </Button>
          </p>
        ) : (
          <p className="flex h-6.5 items-center text-xs compact:h-5">
            {t("Translating…")}
          </p>
        )}
      </div>
      <div className="narrow:absolute narrow:right-1 narrow:bottom-1 narrow:over-text flex h-6.5 items-center justify-end opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 compact:h-5 compact:**:[button]:size-target">
        {current?.text ? (
          <CopyButton
            iconOnly
            size="icon-xs"
            variant="ghost"
            label={t("Copy translation")}
            text={current.text}
          />
        ) : null}
      </div>
    </>
  );
}

/** Turns true, once, when the element comes within a screen of the page body. */
function useNearScreen(active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const element = ref.current;
    if (!active || near || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      {
        root: element.closest('[data-slot="page-body"]'),
        rootMargin: "100% 0px",
      },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [active, near]);
  return { ref, near };
}
