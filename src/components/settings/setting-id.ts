/** Fired on a row before search scrolls to it, so folded groups can open. */
export const SETTING_REVEAL_EVENT = "wakenote:setting-reveal";

/** "Show dB unit" → "show-db-unit" */
export function settingId(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
}

const REVEAL_MS = 260;

/** The row's own control, before a help or link button in its label. */
const CONTROL =
  "input, textarea, [role=slider], [role=switch], [role=combobox], [role=radio]";
const CURRENT_CHOICE = "[role=radio][aria-checked=true]";

/** Tints a row for a moment. It needs `data-[flash=true]:animate-flash`. */
export function flashRow(row: HTMLElement) {
  row.dataset.flash = "true";
  row.addEventListener("animationend", () => delete row.dataset.flash, {
    once: true,
  });
}

/**
 * Scrolls to a setting and flashes it. `fallback` names the setting that decides
 * whether this one is shown. Returns a function that cancels a jump still
 * waiting for its folded group to open.
 */
export function revealSetting(
  root: ParentNode,
  label: string,
  fallback?: string,
): () => void {
  const find = (name: string) =>
    root.querySelector<HTMLElement>(`[data-setting="${settingId(name)}"]`);
  const row = find(label) ?? (fallback ? find(fallback) : null);
  if (!row) {
    // A section has a name of its own. It may be open already, scrolled down.
    if (root instanceof HTMLElement) root.scrollTop = 0;
    return () => {};
  }
  const folded = row.closest("[inert]") !== null;
  row.dispatchEvent(new CustomEvent(SETTING_REVEAL_EVENT, { bubbles: true }));
  const timer = window.setTimeout(
    () => {
      const page = row.closest('[data-slot="page-body"]');
      const fits =
        row.offsetHeight <= (page?.clientHeight ?? window.innerHeight);
      row.scrollIntoView?.({ block: fits ? "center" : "start" });
      flashRow(row);
      const control =
        row.querySelector<HTMLElement>(CURRENT_CHOICE) ??
        row.querySelector<HTMLElement>(CONTROL) ??
        row.querySelector("button");
      if (!fits) control?.scrollIntoView?.({ block: "nearest" });
      control?.focus({ preventScroll: true });
      if (!row.contains(document.activeElement)) {
        // A control that is off or missing cannot take the focus.
        row.tabIndex = -1;
        row.focus({ preventScroll: true });
      }
    },
    folded ? REVEAL_MS : 0,
  );
  return () => window.clearTimeout(timer);
}
