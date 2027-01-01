/** True on a Mac, where Command is the primary shortcut modifier. */
export function usesMetaModifier(
  platform = typeof navigator === "undefined" ? "" : navigator.platform,
  userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent,
): boolean {
  const haystack = `${platform} ${userAgent}`.toLowerCase();
  return haystack.includes("mac");
}

export function isPrimaryModifier(event: {
  metaKey: boolean;
  ctrlKey: boolean;
}): boolean {
  if (usesMetaModifier()) {
    return event.metaKey && !event.ctrlKey;
  }
  return event.ctrlKey && !event.metaKey;
}

export function primaryModifierEventInit(): {
  metaKey?: boolean;
  ctrlKey?: boolean;
} {
  return usesMetaModifier() ? { metaKey: true } : { ctrlKey: true };
}

/** Label shown on shortcut hints: ⌘K on a Mac, Ctrl+K elsewhere. */
export function shortcutHint(key: string): string {
  return usesMetaModifier() ? `⌘${key}` : `Ctrl+${key}`;
}

export function primaryModifierKeyboard(key: string): string {
  return usesMetaModifier()
    ? `{Meta>}${key}{/Meta}`
    : `{Control>}${key}{/Control}`;
}

/** Menu label for revealing a file. macOS says Finder; Windows says File Explorer. */
export function showInFileManagerLabel():
  | "Show in Finder"
  | "Show in File Explorer" {
  return usesMetaModifier() ? "Show in Finder" : "Show in File Explorer";
}

export function showRecordingsInFileManagerLabel():
  | "Show recordings in Finder"
  | "Show recordings in File Explorer" {
  return usesMetaModifier()
    ? "Show recordings in Finder"
    : "Show recordings in File Explorer";
}

export function textSizeShortcutHint():
  | "Makes everything in the window larger. ⌘+, ⌘− and ⌘0 do the same."
  | "Makes everything in the window larger. Ctrl++, Ctrl+− and Ctrl+0 do the same." {
  return usesMetaModifier()
    ? "Makes everything in the window larger. ⌘+, ⌘− and ⌘0 do the same."
    : "Makes everything in the window larger. Ctrl++, Ctrl+− and Ctrl+0 do the same.";
}
