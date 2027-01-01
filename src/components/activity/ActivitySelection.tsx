import { RefreshCwIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ModelSelectGroups } from "@/components/ModelSelectGroups";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SelectionBar } from "@/components/ui/selection-bar";
import { t } from "@/i18n";
import { preferredReprocessingModelId } from "@/lib/activity-queue";
import type { ModelDescriptor } from "@/lib/types";

const MODEL_STORAGE_KEY = "wakenote.activity.reprocessing-model";

/** The model for transcribing a selection again. Only an explicit choice is remembered. */
export function useReprocessingModel(
  available: ModelDescriptor[],
  selectedModelId: string,
) {
  const [chosen, setChosen] = useState(() => {
    try {
      return window.localStorage.getItem(MODEL_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  // A chosen model that is unavailable for now stays chosen underneath.
  const modelId = available.some((model) => model.id === chosen)
    ? chosen
    : preferredReprocessingModelId(available, selectedModelId);
  const choose = (next: string) => {
    setChosen(next);
    try {
      window.localStorage.setItem(MODEL_STORAGE_KEY, next);
    } catch {
      // The choice still holds for this visit.
    }
  };
  return [modelId, choose] as const;
}

export function ActivitySelectionBar({
  count,
  matchingCount,
  rerunnableCount,
  models,
  modelId,
  reprocessing,
  trashing,
  onModel,
  onSelectAll,
  onReprocess,
  onTrash,
  onClear,
}: {
  count: number;
  matchingCount: number;
  rerunnableCount: number;
  models: ModelDescriptor[];
  modelId: string;
  reprocessing: boolean;
  trashing: boolean;
  onModel: (modelId: string) => void;
  onSelectAll: () => void;
  onReprocess: () => void;
  onTrash: () => void;
  onClear: () => void;
}) {
  return (
    <SelectionBar count={count} onClear={onClear}>
      {count < matchingCount ? (
        <Button type="button" size="sm" variant="ghost" onClick={onSelectAll}>
          {t("Select all {count}", { count: matchingCount })}
        </Button>
      ) : null}
      {rerunnableCount === 0 ? null : models.length === 0 ? (
        <span className="px-2 text-xs text-muted-foreground">
          {t("No model is ready to transcribe again")}
        </span>
      ) : (
        <>
          <Select
            value={modelId}
            onValueChange={onModel}
            disabled={reprocessing}
          >
            <SelectTrigger
              size="sm"
              aria-label={t("Model to transcribe again with")}
              className="max-w-44"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <ModelSelectGroups models={models} />
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            disabled={reprocessing}
            onClick={onReprocess}
          >
            <RefreshCwIcon data-icon="inline-start" />
            {reprocessing
              ? t("Transcribing again…")
              : t("Transcribe {count} again", { count: rerunnableCount })}
          </Button>
        </>
      )}
      <Button
        type="button"
        size="sm"
        variant="destructive"
        disabled={trashing}
        onClick={onTrash}
      >
        <Trash2Icon data-icon="inline-start" />
        <span className="max-[900px]:sr-only">
          {t(trashing ? "Moving…" : "Move to Trash")}
        </span>
      </Button>
    </SelectionBar>
  );
}
