import { revealSetting } from "./setting-id";

/** Opens Settings › Integrations at one of its rows. */
export function openIntegration(label: string) {
  // The tabs live in the sidebar and choose their page on mouse down.
  document
    .querySelector('[role="tab"][id$="-trigger-integrations"]')
    ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  window.setTimeout(() => revealSetting(document, label));
}
