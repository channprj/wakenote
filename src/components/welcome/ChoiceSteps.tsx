import {
  AccessibilityIcon,
  CheckIcon,
  MicIcon,
  MonitorSpeakerIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PermissionKind } from "@/lib/permission-guidance";
import type { AppPermissions, AppSettings } from "@/lib/types";
import { cn } from "@/lib/utils";
import appIcon from "../../../src-tauri/icons/128x128@2x.png";
import { ChoiceCards } from "./ChoiceCards";
import type { TourCopy, TourLanguage } from "./tour-copy";

export function LanguageStep({
  copy,
  language,
  onLanguage,
}: {
  copy: TourCopy["language"];
  language: TourLanguage;
  onLanguage: (language: TourLanguage) => void;
}) {
  const greeting = (hello: string, tagline: string) => (
    <span className="grid h-32 content-center gap-1 border-b bg-muted/40 px-5">
      <span className="text-2xl font-semibold tracking-[-0.018em]">
        {hello}
      </span>
      <span className="text-sm text-muted-foreground">{tagline}</span>
    </span>
  );
  return (
    <div className="mx-auto grid max-w-140 gap-8">
      <img
        src={appIcon}
        alt=""
        className="mx-auto size-22 rounded-[1.25rem]"
      />
      <ChoiceCards
        hideLabel
        label={copy.title}
        value={language}
        onValueChange={onLanguage}
        className="grid-cols-2"
        options={[
          {
            value: "en",
            lang: "en",
            label: "English",
            picture: greeting("Hello", "The note that wakes when you speak."),
          },
          {
            value: "ko",
            lang: "ko",
            label: "한국어",
            picture: greeting("안녕하세요", "말하면 깨어나는 노트."),
          },
        ]}
      />
    </div>
  );
}

export function LookStep({
  copy,
  settings,
  onPatch,
}: {
  copy: TourCopy["look"];
  settings: AppSettings;
  onPatch: (patch: Partial<AppSettings>) => void;
}) {
  return (
    <div className="grid gap-5">
      <ChoiceCards
        label={copy.theme}
        value={settings.theme_mode}
        onValueChange={(theme_mode) => onPatch({ theme_mode })}
        className="grid-cols-3"
        options={[
          {
            value: "light",
            label: copy.light,
            picture: <WindowPicture className="bg-white text-neutral-900" />,
          },
          {
            value: "dark",
            label: copy.dark,
            picture: <WindowPicture className="bg-neutral-900 text-white" />,
          },
          {
            value: "system",
            label: copy.system,
            picture: (
              <span className="relative block">
                <WindowPicture className="bg-white text-neutral-900" />
                <WindowPicture className="absolute inset-0 bg-neutral-900 text-white [clip-path:polygon(60%_0,100%_0,100%_100%,40%_100%)]" />
              </span>
            ),
          },
        ]}
      />
      <ChoiceCards
        label={copy.density}
        value={settings.interface_density}
        onValueChange={(interface_density) => onPatch({ interface_density })}
        className="grid-cols-2"
        options={[
          {
            value: "comfortable",
            label: copy.comfortable,
            picture: <RowsPicture rows={3} className="gap-3.5" />,
          },
          {
            value: "compact",
            label: copy.compact,
            picture: <RowsPicture rows={6} className="gap-1.5" />,
          },
        ]}
      />
    </div>
  );
}

function WindowPicture({ className }: { className: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("flex h-20 border-b *:p-2.5", className)}
    >
      <span className="grid w-1/4 content-start gap-1.5 bg-current/6">
        <span className="h-1.5 rounded-full bg-primary" />
        <span className="h-1.5 rounded-full bg-current/20" />
        <span className="h-1.5 rounded-full bg-current/20" />
      </span>
      <span className="grid flex-1 content-start gap-1.5">
        <span className="h-2 w-1/3 rounded-full bg-current/50" />
        <span className="h-1.5 w-4/5 rounded-full bg-current/20" />
        <span className="h-1.5 w-3/5 rounded-full bg-current/20" />
      </span>
    </span>
  );
}

const ROW_WIDTHS = ["w-4/5", "w-3/5", "w-2/3", "w-3/4", "w-1/2", "w-2/3"];

function RowsPicture({ rows, className }: { rows: number; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid h-20 content-center border-b bg-muted/40 px-4",
        className,
      )}
    >
      {ROW_WIDTHS.slice(0, rows).map((width, index) => (
        <span key={index} className="flex gap-3">
          <span className="h-1.5 w-5 rounded-full bg-primary/60" />
          <span className="flex-1">
            <span
              className={cn("block h-1.5 rounded-full bg-foreground/25", width)}
            />
          </span>
        </span>
      ))}
    </span>
  );
}

const PERMISSIONS = [
  ["microphone", MicIcon],
  ["accessibility", AccessibilityIcon],
  ["screen_recording", MonitorSpeakerIcon],
] as const satisfies readonly (readonly [PermissionKind, typeof MicIcon])[];

export function ReadyStep({
  copy,
  permissions,
  onAllow,
}: {
  copy: TourCopy["ready"];
  permissions: AppPermissions;
  onAllow: (permission: PermissionKind) => void;
}) {
  return (
    <div className="grid gap-4">
      <ul className="divide-y rounded-2xl border bg-card shadow-pop">
        {PERMISSIONS.map(([permission, Icon]) => (
          <li
            key={permission}
            className="flex min-h-19 items-center gap-4 px-5 py-3"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Icon aria-hidden="true" className="size-5" />
            </span>
            <p className="min-w-0 flex-1">
              <span className="block text-base font-medium">
                {copy[permission]}
              </span>
              <span className="text-muted-foreground">
                {copy[`${permission}Use`]}
              </span>
            </p>
            {permissions[permission].status === "granted" ? (
              <span className="flex h-8 items-center gap-1.5 text-sm text-muted-foreground">
                <CheckIcon aria-hidden="true" className="size-4 text-success" />
                {copy.allowed}
              </span>
            ) : (
              <Button
                type="button"
                variant="outline"
                aria-label={`${copy.allow}: ${copy[permission]}`}
                onClick={() => onAllow(permission)}
              >
                {copy.allow}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p className="text-center text-xs text-muted-foreground">{copy.again}</p>
    </div>
  );
}
