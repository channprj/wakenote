import type { SettingsSection } from "@/lib/navigation";

/** Row callbacks. Their identity never changes, so unchanged rows stay still. */
export interface ActivityRowActions {
  toggleOpen: (id: number) => void;
  toggleSelected: (id: number, extend: boolean) => void;
  play: (id: number) => void;
  retry: (id: number) => void;
  skip: (id: number) => void;
  cancel: (id: number) => void;
  openSettings: (section: SettingsSection, setting?: string) => void;
  reprocess: (id: number, modelId: string) => void;
  reveal: (path: string) => void;
  trash: (id: number) => void;
  /** Its menu opened or closed. */
  menu: (id: number, open: boolean) => void;
}
