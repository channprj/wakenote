import { CircleAlertIcon, PenLineIcon } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { rememberedLanguage, setLanguage, t, translate } from "@/i18n";
import { backendText } from "@/i18n/backend";
import { rememberedAppearance } from "@/lib/appearance";
import { boxAlpha, textOutline } from "@/lib/overlay-box";
import {
  type LevelMeter,
  METER_HEIGHT,
  METER_WIDTH,
  type MeterMode,
} from "./level-meter";
import { DICTATION_LIMIT_SECONDS, type DictationView } from "./overlay-state";

/** A microphone usually opens sooner, so most recordings never say it. */
const SLOW_START_MS = 400;

function formatElapsed(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function Elapsed({
  startedAt,
  running,
}: {
  startedAt: number;
  running: boolean;
}) {
  const elapsedMs = () => Math.max(0, performance.now() - startedAt);
  const [seconds, setSeconds] = useState(() => Math.floor(elapsedMs() / 1_000));
  useEffect(() => {
    if (!running) return;
    let timer = 0;
    const tick = () => {
      const elapsed = elapsedMs();
      setSeconds(Math.floor(elapsed / 1_000));
      timer = window.setTimeout(tick, 1_000 - (elapsed % 1_000));
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [startedAt, running]);
  const left = Math.max(0, DICTATION_LIMIT_SECONDS - seconds);
  const lastMinute = left <= 60;
  return (
    <>
      {lastMinute ? (
        <span className="overlay-sr-only">{t("1 minute left")}</span>
      ) : null}
      <span className="overlay-dictation__elapsed" aria-hidden="true">
        {lastMinute
          ? t("{time} left", { time: formatElapsed(left) })
          : formatElapsed(seconds)}
      </span>
    </>
  );
}

/**
 * What the moving bars do not already say, such as a missing microphone. The
 * capsule stays small, so it is shorter than what screen readers get.
 */
function recordingHint(message: string | null): string | null {
  if (!message || message === "Listening…" || message === "Starting…") {
    return null;
  }
  return message
    .replace(/^Listening · /, "")
    .replace(/^(Primary|Secondary) mic only/, "$1 only");
}

const WITH_LANGUAGE = /^(.+), (to \S+)$/;

/**
 * A message of the backend, or a part of one, in the language of the app. The
 * parsing here reads the English text; only what is drawn is translated.
 */
function shown(text: string): string {
  const [, step, rest] = /^(Listening|Rewriting) · (.+)$/.exec(text) ?? [];
  if (step) return `${translate(step)} · ${shown(rest)}`;
  const [, what, language] = WITH_LANGUAGE.exec(text) ?? [];
  if (language) {
    return t("{mode}, {language}", {
      mode: shown(what),
      language: shown(language),
    });
  }
  const [, translating] = /^Translating (to .+)…$/.exec(text) ?? [];
  if (translating) {
    return t("Translating {language}…", { language: shown(translating) });
  }
  const [, next] = /^Next: (.+)$/.exec(text) ?? [];
  if (next) return t("Next: {name}", { name: translate(next) });
  const [, silent] = /^No sound from (.+)$/.exec(text) ?? [];
  if (silent) return t("No sound from {name}", { name: silent });
  // "To English", "to English", and "to English…" have one Korean.
  const [, target, dots] = /^[Tt](o \S+?)(…?)$/.exec(text) ?? [];
  if (target) {
    const key = `t${target}`;
    const korean = translate(key);
    return korean === key ? text : korean + dots;
  }
  return text
    .split(" · ")
    .map((part) => translate(part))
    .join(" · ");
}

/** A language keeps its own line, so a long mode name cannot cut it off. */
function Lines({ text }: { text: string }) {
  const [, what, language] =
    WITH_LANGUAGE.exec(text) ?? /^(Translating) (to .+)$/.exec(text) ?? [];
  if (!language) return shown(text);
  return (
    <>
      <span className="overlay-sr-only">{shown(text)}</span>
      <span className="overlay-dictation__line" aria-hidden="true">
        {shown(what)}
      </span>
      <span className="overlay-dictation__line" aria-hidden="true">
        {shown(language)}
      </span>
    </>
  );
}

/**
 * The mode gets the full width under a missing microphone and the time. When
 * even that is too narrow, only the name of the mode is cut.
 */
function ModeLine({ text }: { text: string }) {
  const [, mode, language] = WITH_LANGUAGE.exec(text) ?? [null, text];
  return (
    <span className="overlay-dictation__second" aria-hidden="true">
      <span className="overlay-dictation__line">{shown(mode ?? "")}</span>
      {language ? (
        <span>{t(", {language}", { language: shown(language) })}</span>
      ) : null}
    </span>
  );
}

function useSlowStart({ state, message }: DictationView): boolean {
  const starting = state === "recording" && message === "Starting…";
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!starting) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_START_MS);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [starting]);
  return starting && slow;
}

interface Label {
  id: string;
  render: (current: boolean) => ReactNode;
}

function labelFor(dictation: DictationView, slowStart: boolean): Label {
  const { state, message, startedAt, leaving } = dictation;
  if (state === "error" || state === "notice") {
    const text = message ?? "Dictation failed";
    const Icon = state === "error" ? CircleAlertIcon : PenLineIcon;
    return {
      id: `${state} ${text}`,
      render: () => (
        <>
          <Icon className="overlay-dictation__icon" aria-hidden="true" />
          <span className="overlay-dictation__message">
            {backendText(text)}
          </span>
        </>
      ),
    };
  }
  if (state === "transcribing" || slowStart) {
    const text = message ?? "Transcribing…";
    return {
      id: `${state} ${text}`,
      render: () => (
        <span className="overlay-dictation__message">
          <Lines text={text} />
        </span>
      ),
    };
  }
  const hint = recordingHint(message);
  const [, silent] =
    /^No sound from (.+?)(?: Microphone)?$/.exec(hint ?? "") ?? [];
  const [, microphone, mode] =
    /^((?:Primary|Secondary) only) · (.+)$/.exec(hint ?? "") ?? [];
  return {
    id: `recording ${hint ?? ""}`,
    render: (current) => (
      <>
        <span className="overlay-sr-only">
          {shown(message ?? "Listening…")}
        </span>
        {hint ? (
          <span className="overlay-dictation__hint" aria-hidden="true">
            <Lines text={silent ? "No sound" : (microphone ?? hint)} />
          </span>
        ) : null}
        <Elapsed startedAt={startedAt} running={current && !leaving} />
        {mode ? <ModeLine text={mode} /> : null}
        {silent ? (
          <span className="overlay-dictation__second" aria-hidden="true">
            <span className="overlay-dictation__line">{silent}</span>
          </span>
        ) : null}
      </>
    ),
  };
}

/**
 * The capsule is drawn as two halves that slide apart, so its width can follow
 * the content with transforms alone. Glass is one piece with a width, because
 * each half would show the other one behind it.
 */
function followContentWidth(content: HTMLElement | null) {
  const capsule = content?.parentElement;
  if (!content || !capsule) return;
  const [left, right] = capsule.querySelectorAll<HTMLElement>(
    ".overlay-dictation__pill",
  );
  const observer = new ResizeObserver(() => {
    const half = Math.ceil(content.offsetWidth / 2);
    if (content.style.transform) capsule.dataset.morph = "";
    content.style.transform = `translateX(${-half}px)`;
    if (!right) {
      left.style.width = `${half * 2}px`;
      return;
    }
    left.style.transform = `translateX(${-half}px)`;
    right.style.transform = `translateX(${half}px)`;
  });
  observer.observe(content);
  return () => {
    observer.disconnect();
    delete capsule.dataset.morph;
  };
}

/** Plain properties rather than variables, for the reason in `Caption.tsx`. */
function pillStyle(
  tone: "light" | "dark",
  { background_style, background_opacity }: DictationView["style"],
): CSSProperties {
  const opacity = boxAlpha(background_style, background_opacity);
  return {
    backgroundColor: `rgb(${tone === "light" ? "255 255 255" : "0 0 0"} / ${opacity})`,
    // The glass material would fill the shadow as well.
    boxShadow:
      background_style === "glass"
        ? undefined
        : `0 3px 12px rgb(0 0 0 / ${0.28 * opacity})`,
  };
}

function meterMode({ state, leaving }: DictationView): MeterMode {
  if (leaving) return "still";
  if (state === "recording") return "live";
  return state === "transcribing" ? "busy" : "still";
}

export function DictationCapsule({
  dictation,
  meter,
}: {
  dictation: DictationView;
  meter: LevelMeter;
}) {
  const { state, style, leaving } = dictation;
  const [accent] = useState(() => {
    setLanguage(rememberedLanguage());
    return rememberedAppearance().accent;
  });
  const label = labelFor(dictation, useSlowStart(dictation));

  // The label before this one stays mounted, transparent, until the next
  // change, so it can fade out without a timer.
  const [labels, setLabels] = useState({
    current: label,
    previous: null as Label | null,
  });
  if (labels.current.id !== label.id) {
    setLabels({ current: label, previous: labels.current });
  }
  const { previous } = labels;

  const mode = meterMode(dictation);
  const tone = style.background_color === "#ffffff" ? "light" : "dark";
  const glass = style.background_style === "glass";
  useLayoutEffect(() => meter.show(mode), [meter, mode, tone]);
  const pill = (
    <span
      className={`overlay-dictation__pill${glass ? " overlay-glass" : ""}`}
      style={pillStyle(tone, style)}
    />
  );
  const outline = Math.min(2, style.text_outline_width_px);

  return (
    <div
      className="overlay-dictation"
      data-state={state}
      data-tone={tone}
      data-accent={accent}
      data-leaving={leaving || undefined}
      role="status"
      aria-live={state === "error" ? "assertive" : "polite"}
    >
      {glass ? (
        pill
      ) : (
        <>
          <span className="overlay-dictation__half" data-side="left">
            {pill}
          </span>
          <span className="overlay-dictation__half" data-side="right">
            {pill}
          </span>
        </>
      )}
      <div
        // Another kind of pill has to be measured for again.
        key={`${glass}`}
        className="overlay-dictation__content"
        ref={followContentWidth}
      >
        <canvas
          ref={meter.attach}
          className="overlay-dictation__meter"
          style={{ width: METER_WIDTH, height: METER_HEIGHT }}
          aria-hidden="true"
        />
        <span
          className="overlay-dictation__labels"
          style={
            outline > 0
              ? {
                  ...textOutline(outline, style.text_outline_color),
                  textShadow: "none",
                }
              : undefined
          }
        >
          {previous ? (
            <span
              key={previous.id}
              className="overlay-dictation__label"
              data-previous=""
              aria-hidden="true"
            >
              {previous.render(false)}
            </span>
          ) : null}
          <span key={label.id} className="overlay-dictation__label">
            {label.render(true)}
          </span>
        </span>
      </div>
    </div>
  );
}
