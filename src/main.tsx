import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { TooltipProvider } from "./components/ui/tooltip";
import { currentLanguage, setLanguage } from "./i18n";
import { applyAppearance, rememberedAppearance } from "./lib/appearance";
import { devFixtures } from "./lib/dev-fixtures";
import { installDiagnosticErrorLogging } from "./lib/diagnostic-log";
import { followPageZoom } from "./lib/page-zoom";
import { isTauriRuntime, seedBrowserFixtures } from "./lib/tauri-client";
import { seedBrowserWebhookHistory } from "./lib/webhook-history";
import "./styles.css";

// Outside Tauri the backend is a mock that starts empty, which leaves every
// screen blank. Seed it so `pnpm dev` shows the app with real content.
if (!isTauriRuntime()) {
  seedBrowserFixtures(devFixtures());
  seedBrowserWebhookHistory();
} else {
  void followPageZoom();
}

installDiagnosticErrorLogging();
// Before the first paint; the settings arrive later and follow macOS from there.
applyAppearance(rememberedAppearance())();
setLanguage(currentLanguage());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <App />
    </TooltipProvider>
  </StrictMode>,
);
