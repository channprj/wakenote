import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { t } from "@/i18n";
import type { AppSettings } from "@/lib/types";
import { isSameFolder } from "./settings-helpers";
import type { SettingsActions } from "./types";

const FOLDER_TOAST = "save-folder-changed";

/**
 * Says where earlier recordings are once another folder is in use, however it
 * was picked. Runs beside the pages: the lists that are empty now are on other
 * ones, and a typed path is saved as its page is left.
 */
export function useSaveFolderNotice(
  { save_root: folder, save_root_confirmed: confirmed }: AppSettings,
  onPatch: SettingsActions["onPatch"],
) {
  const last = useRef({ folder, confirmed });
  /** Where Undo leads while the notice is up. */
  const offered = useRef<string | null>(null);
  useEffect(() => {
    const before = last.current;
    // An emptied field is not a place. The folder from before it still counts.
    if (folder.trim()) last.current = { folder, confirmed };
    // By Undo, or because the change could not be saved.
    const returned = offered.current === folder;
    if (!returned && isSameFolder(before.folder, folder)) return;
    offered.current = null;
    if (returned || !before.confirmed || !before.folder.trim()) {
      toast.dismiss(FOLDER_TOAST);
      return;
    }
    offered.current = before.folder;
    const forget = () => {
      offered.current = null;
    };
    toast(t("Save folder changed"), {
      id: FOLDER_TOAST,
      description: t("Earlier recordings stay in {folder}.", {
        folder: before.folder,
      }),
      duration: 15_000,
      closeButton: true,
      action: {
        label: t("Undo"),
        onClick: () => void onPatch({ save_root: before.folder }),
      },
      onAutoClose: forget,
      onDismiss: forget,
    });
  }, [folder, confirmed, onPatch]);
}
