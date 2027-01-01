import { AudioLinesIcon, ChevronDownIcon, MicIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { t, translate } from "@/i18n";
import {
  normalizeCaptureMicrophones,
  rebindCaptureMicrophones,
} from "@/lib/capture-controls";
import {
  formatModelLabel,
  groupModelsByLocation,
  isUsableModel,
} from "@/lib/models";
import type {
  AppSettings,
  MicrophoneDevice,
  ModelDescriptor,
} from "@/lib/types";

function SourceMenu({
  name,
  icon,
  value,
  onOpen,
  onManage,
  manageLabel,
  children,
}: {
  name: string;
  icon: ReactNode;
  value: string;
  onOpen?: () => void;
  onManage: () => void;
  manageLabel: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenu onOpenChange={(open) => open && onOpen?.()}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={`${name}: ${value}`}
          className="max-w-64 min-w-0 shrink"
        >
          {icon}
          <span className="truncate">{value}</span>
          <ChevronDownIcon className="size-3! opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72" collisionPadding={8}>
        {children}
        {/* A long list scrolls behind the way to manage it. */}
        <div className="sticky -bottom-1 -mx-1 -mb-1 bg-popover px-1 pb-1">
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onManage}>{manageLabel}</DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Switches the primary microphone and keeps the secondary one. */
export function MicrophoneMenu({
  settings,
  microphones,
  onPatch,
  onOpen,
  onManage,
}: {
  settings: AppSettings;
  microphones: readonly MicrophoneDevice[];
  onPatch: (patch: Partial<AppSettings>) => void;
  /** Loads the list again, so that it has a microphone plugged in just now. */
  onOpen: () => void;
  onManage: () => void;
}) {
  const [primary, ...secondary] = rebindCaptureMicrophones(
    settings.capture_microphones,
    microphones,
  );
  // The default entry is named by the app, the others by their makers.
  const shownName = ({ id, label }: { id: string; label: string }) =>
    id === "default" ? translate(label) : label;
  return (
    <SourceMenu
      name={t("Microphone")}
      icon={<MicIcon data-icon="inline-start" />}
      value={[primary, ...secondary].map(shownName).join(" + ")}
      onOpen={onOpen}
      onManage={onManage}
      manageLabel={t("Microphone settings…")}
    >
      <DropdownMenuLabel>{t("Microphone")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={primary.id}
        onValueChange={(id) => {
          const device = microphones.find((entry) => entry.id === id);
          if (!device) return;
          const { label, core_audio_uid } = device;
          onPatch({
            capture_microphones: normalizeCaptureMicrophones([
              { id, label, core_audio_uid },
              ...secondary,
            ]),
          });
        }}
      >
        {microphones.map((device) => (
          <DropdownMenuRadioItem
            key={device.id}
            value={device.id}
            disabled={!device.available}
          >
            <span className="truncate">{shownName(device)}</span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </SourceMenu>
  );
}

/** Switches the transcription model among the ones that can run now. */
export function ModelMenu({
  selectedModelId,
  models,
  onPatch,
  onManage,
}: {
  selectedModelId: string;
  models: ModelDescriptor[];
  onPatch: (patch: Partial<AppSettings>) => void;
  onManage: () => void;
}) {
  return (
    <SourceMenu
      name={t("Transcription model")}
      icon={<AudioLinesIcon data-icon="inline-start" />}
      value={formatModelLabel(selectedModelId, models)}
      onManage={onManage}
      manageLabel={t("Get more models…")}
    >
      <DropdownMenuRadioGroup
        value={selectedModelId}
        onValueChange={(selected_model) => onPatch({ selected_model })}
      >
        {groupModelsByLocation(models.filter(isUsableModel)).map((group) => (
          <div key={group.kind} role="group" aria-label={group.label}>
            <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
            {group.models.map((model) => (
              <DropdownMenuRadioItem key={model.id} value={model.id}>
                <span className="truncate">{model.display_name}</span>
              </DropdownMenuRadioItem>
            ))}
          </div>
        ))}
      </DropdownMenuRadioGroup>
    </SourceMenu>
  );
}
