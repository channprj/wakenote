import { createContext } from "react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { t } from "@/i18n";
import type { AppSettings } from "@/lib/types";
import { DictionaryEntryDialog } from "./DictionaryEntryDialog";

/** Opens `CorrectWordDialog` with the wrong word, or "" when none is known. */
export const CorrectWordContext = createContext<
  ((heard: string) => void) | null
>(null);

/** Teaches the Dictionary a word that came out wrong in a text. */
export function CorrectWordDialog({
  heard,
  settings,
  onPatch,
  onClose,
}: {
  /** Null keeps it closed. */
  heard: string | null;
  settings: Pick<AppSettings, "dictionary" | "dictionary_enabled">;
  /** Must reject when the settings could not be saved. */
  onPatch: (patch: Partial<AppSettings>) => Promise<void>;
  onClose: () => void;
}) {
  return (
    <Dialog open={heard !== null} onOpenChange={(open) => !open && onClose()}>
      {heard !== null ? (
        <DictionaryEntryDialog
          entry={null}
          heard={heard}
          settings={settings}
          onPatch={onPatch}
          onSaved={({ term }) =>
            toast.success(t("{term} is in the Dictionary", { term }))
          }
          onClose={onClose}
        />
      ) : null}
    </Dialog>
  );
}
