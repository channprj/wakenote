import { Dialog } from "radix-ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { keepWhileComposing } from "@/components/ui/dialog";
import { useLanguage } from "@/i18n";
import { isComposingKey } from "@/lib/composition";
import { isPrimaryModifier } from "@/lib/primary-modifier";
import {
  missingPermissions,
  type PermissionKind,
} from "@/lib/permission-guidance";
import type { AppPermissions, AppSettings } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CaptureDemo } from "./CaptureDemo";
import { LanguageStep, LookStep, ReadyStep } from "./ChoiceSteps";
import { DictationDemo, shortcutKeys } from "./DictationDemo";
import { FindDemo } from "./FindDemo";
import { MeetingDemo } from "./MeetingDemo";
import { TOUR_COPY } from "./tour-copy";
import { rememberTourStep, unfinishedTourStep } from "./tour-memory";

interface WelcomeTourProps {
  settings: AppSettings;
  permissions: AppPermissions;
  /** Input is off and nothing keeps it from starting. */
  canStartInput: boolean;
  onPatch: (patch: Partial<AppSettings>) => void;
  onAllow: (permission: PermissionKind) => void;
  onStartInput: () => void;
  onClose: () => void;
}

const STEPS = [
  "language",
  "capture",
  "dictation",
  "meetings",
  "find",
  "look",
  "ready",
] as const;

/** The main features one by one, each with something to try. */
export default function WelcomeTour({
  open,
  ...props
}: WelcomeTourProps & { open: boolean }) {
  return (
    <Dialog.Root open={open}>
      <Dialog.Portal>
        <Tour {...props} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Tour({
  settings,
  permissions,
  canStartInput,
  onPatch,
  onAllow,
  onStartInput,
  onClose,
}: WelcomeTourProps) {
  const language = useLanguage();
  const [{ index, forward }, setPlace] = useState(() => {
    const unfinished = unfinishedTourStep();
    const index = STEPS.findIndex((id) => id === unfinished);
    return { index: Math.max(0, index), forward: true };
  });
  const contentRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const copy = TOUR_COPY[language];
  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  const goTo = (next: number) => {
    if (next < 0 || next >= STEPS.length || next === index) return;
    setPlace({ index: next, forward: next > index });
    rememberTourStep(STEPS[next]);
  };
  const end = (then: () => void) => {
    rememberTourStep(null);
    then();
  };
  const skip = () => {
    end(onClose);
    toast(copy.skipped);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (isComposingKey(event)) return;
    const { altKey, code, ctrlKey, metaKey, shiftKey } = event;
    if (isPrimaryModifier(event)) {
      // The page behind the tour must not change under it.
      if (!/^(?:Key[KF]|Comma|Digit\d)$/.test(code)) return;
      event.preventDefault();
      event.stopPropagation();
      if (code === "KeyK") {
        contentRef.current
          ?.querySelector<HTMLElement>("[data-tour-find]")
          ?.focus();
      }
      return;
    }
    if (altKey || ctrlKey || shiftKey) return;
    if (code !== "ArrowRight" && code !== "ArrowLeft") return;
    if ((event.target as Element).closest("input, textarea, [role='tab']"))
      return;
    event.preventDefault();
    goTo(index + (code === "ArrowRight" ? 1 : -1));
  };
  const latestKeyDown = useRef(handleKeyDown);
  latestKeyDown.current = handleKeyDown;
  useEffect(() => {
    const handle = (event: KeyboardEvent) => latestKeyDown.current(event);
    window.addEventListener("keydown", handle, true);
    return () => window.removeEventListener("keydown", handle, true);
  }, []);

  const steps: Record<(typeof STEPS)[number], () => ReactNode> = {
    language: () => (
      <LanguageStep
        copy={copy.language}
        language={language}
        onLanguage={(app_language) => onPatch({ app_language })}
      />
    ),
    capture: () => <CaptureDemo copy={copy.capture} />,
    dictation: () => (
      <DictationDemo
        copy={copy.dictation}
        shortcut={settings.dictation_shortcut}
        enabled={settings.dictation_enabled}
        allowed={
          missingPermissions("dictation_recording", permissions).length +
            missingPermissions("dictation_insertion", permissions).length ===
          0
        }
        onEnabledChange={(dictation_enabled) => onPatch({ dictation_enabled })}
      />
    ),
    meetings: () => <MeetingDemo copy={copy.meetings} />,
    find: () => <FindDemo copy={copy.find} />,
    look: () => (
      <LookStep copy={copy.look} settings={settings} onPatch={onPatch} />
    ),
    ready: () => (
      <ReadyStep
        copy={copy.ready}
        permissions={permissions}
        onAllow={onAllow}
      />
    ),
  };
  const { title, body } = copy[step];

  return (
    <Dialog.Content
      ref={contentRef}
      lang={language}
      data-slot="welcome-tour"
      className="fixed inset-0 z-50 flex flex-col bg-background text-sm text-foreground duration-240 outline-none data-closed:animate-out data-closed:fade-out-0 data-open:animate-in data-open:fade-in-0"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        nextRef.current?.focus();
      }}
      onEscapeKeyDown={(event) => {
        keepWhileComposing(event);
        if (!event.defaultPrevented) skip();
      }}
    >
      <header
        data-tauri-drag-region="deep"
        className="flex h-title-bar shrink-0 items-center justify-end px-4"
      >
        {last ? null : (
          <Button type="button" variant="ghost" onClick={skip}>
            {copy.skip}
          </Button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div
          key={step}
          className={cn(
            "mx-auto flex min-h-full w-full max-w-180 animate-in overflow-clip flex-col justify-center px-8 pb-2 narrow:px-4 duration-240 ease-out-soft fade-in-0",
            forward ? "slide-in-from-right-6" : "slide-in-from-left-6",
          )}
        >
          <div aria-live="polite" className="mb-6 text-center">
            <Dialog.Title className="text-3xl font-semibold tracking-[-0.02em] text-balance">
              {title}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-base text-balance whitespace-pre-line text-muted-foreground prose-text">
              {typeof body === "string"
                ? body
                : body(shortcutKeys(settings.dictation_shortcut).join("+"))}
            </Dialog.Description>
          </div>
          {/* As high as a stage, so the title keeps its place. */}
          <div className="min-h-84">{steps[step]()}</div>
        </div>
      </div>
      <footer className="grid h-20 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 px-6 narrow:h-16 narrow:grid-cols-[auto_1fr] narrow:px-4">
        <div>
          {index > 0 ? (
            <Button
              type="button"
              size="lg"
              variant="ghost"
              onClick={() => goTo(index - 1)}
            >
              {copy.back}
            </Button>
          ) : null}
        </div>
        <ol className="flex items-center narrow:hidden">
          {STEPS.map((id, position) => (
            <li key={id}>
              <button
                type="button"
                aria-label={`${copy.step(position + 1, STEPS.length)}: ${copy[id].title}`}
                aria-current={position === index ? "step" : undefined}
                onClick={() => goTo(position)}
                className="group/dot grid h-7 place-items-center rounded-full px-1 outline-none focus-visible:ring-3 focus-visible:ring-focus"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-foreground/20 transition-[width,background-color] duration-240 ease-out-soft group-hover/dot:bg-foreground/40 group-aria-[current=step]/dot:w-6 group-aria-[current=step]/dot:bg-primary" />
              </button>
            </li>
          ))}
        </ol>
        <div className="flex justify-end gap-2">
          {last && canStartInput ? (
            <Button
              type="button"
              size="lg"
              variant="ghost"
              onClick={() => end(onClose)}
            >
              {copy.ready.later}
            </Button>
          ) : null}
          <Button
            ref={nextRef}
            type="button"
            size="lg"
            className="min-w-28"
            // The press that led to the last step must not end it as well, least
            // of all by turning the microphone on.
            onKeyDown={(event) => {
              if (event.repeat) event.preventDefault();
            }}
            onClick={(event) => {
              if (!last) goTo(index + 1);
              else if (event.detail < 2)
                end(canStartInput ? onStartInput : onClose);
            }}
          >
            {!last
              ? copy.next
              : canStartInput
                ? copy.ready.start
                : copy.ready.done}
          </Button>
        </div>
      </footer>
    </Dialog.Content>
  );
}
