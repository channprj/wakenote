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

/**
 * Scrolls to a setting and flashes it. Returns a function that cancels a jump
 * still waiting for its folded group to open.
 */
export function revealSetting(root: ParentNode, label: string): () => void {
  const row = root.querySelector<HTMLElement>(
    `[data-setting="${settingId(label)}"]`,
  );
  if (!row) return () => {};
  const folded = row.closest("[inert]") !== null;
  row.dispatchEvent(new CustomEvent(SETTING_REVEAL_EVENT, { bubbles: true }));
  const timer = window.setTimeout(
    () => {
      row.scrollIntoView?.({ block: "center" });
      row.dataset.flash = "true";
      row.addEventListener("animationend", () => delete row.dataset.flash, {
        once: true,
      });
      row
        .querySelector<HTMLElement>("button, input, textarea, [role=slider]")
        ?.focus({ preventScroll: true });
    },
    folded ? REVEAL_MS : 0,
  );
  return () => window.clearTimeout(timer);
}
