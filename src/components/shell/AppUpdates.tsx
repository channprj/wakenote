import {
  ArrowDownToLineIcon,
  CheckIcon,
  CircleAlertIcon,
  LoaderCircleIcon,
  type LucideIcon,
  RefreshCwIcon,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAppUpdate } from "@/hooks/use-app-update";
import {
  openUpdateRelease,
  updateError,
  updateInstallReadiness,
  type UpdateReadiness,
} from "@/lib/app-update";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { currentLanguage, t, tx } from "@/i18n";
import { backendText } from "@/i18n/backend";
import type { StatusTone } from "@/lib/status-summary";
import { cn } from "@/lib/utils";
import { railHiddenClass } from "./Sidebar";

interface UpdateSummary {
  label: string;
  tone: StatusTone;
  Icon: LucideIcon;
  busy: boolean;
  open: () => void;
}

const UpdateContext = createContext<UpdateSummary | null>(null);

/**
 * Holds the update for as long as the app runs. The sidebar with its button is
 * replaced while Settings is open, and a running install must outlive that.
 */
export function AppUpdates({ children }: { children: ReactNode }) {
  const update = useAppUpdate();
  const [open, setOpen] = useState(false);
  const [readiness, setReadiness] = useState<UpdateReadiness | null>(null);
  const [readinessChecked, setReadinessChecked] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !update.info?.canInstall || update.installing) return;
    let disposed = false;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const next = await updateInstallReadiness();
        if (!disposed) setReadiness(next);
      } catch (error) {
        if (!disposed)
          setReadiness({
            blocker: updateError(error),
            stopsCapture: false,
            resumesCapture: false,
          });
      } finally {
        pending = false;
        if (!disposed) setReadinessChecked(true);
      }
    };
    setReadiness(null);
    setReadinessChecked(false);
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [open, update.info, update.installing]);

  let label = t("Not checked");
  let tone: StatusTone = "neutral";
  let Icon = RefreshCwIcon;
  if (!update.supported) label = t("Desktop app");
  else if (update.installing) {
    label = t("Updating");
    tone = "primary";
    Icon = LoaderCircleIcon;
  } else if (update.checking) {
    label = t("Checking");
    Icon = LoaderCircleIcon;
  } else if (update.checkFailed) {
    label = t("Check failed");
    tone = "warning";
    Icon = CircleAlertIcon;
  } else if (update.info?.status === "available") {
    label = t("Update available");
    tone = "primary";
    Icon = ArrowDownToLineIcon;
  } else if (update.info?.status === "up_to_date") {
    label = t("Latest");
    tone = "success";
    Icon = CheckIcon;
  } else if (update.info?.status === "ahead") {
    label = t("Latest");
    tone = "success";
    Icon = CheckIcon;
  } else if (update.info?.status === "no_release") label = t("No release yet");

  const blocker = readiness?.blocker ?? null;
  const progressLabel =
    update.progress?.phase === "verifying"
      ? t("Verifying update…")
      : update.progress?.phase === "stopping_capture"
        ? t("Pausing Capture input…")
        : update.progress?.phase === "finishing"
          ? t("Finishing current work…")
          : update.progress?.phase === "restarting"
            ? t("Restarting WakeNote…")
            : update.progress?.total
              ? t("Downloading…")
              : t("Preparing download…");
  const percent = update.progress?.total
    ? Math.min(
        100,
        Math.floor((update.progress.downloaded / update.progress.total) * 100),
      )
    : null;
  const explanation = !update.supported
    ? t("Update checks are available in the installed WakeNote desktop app.")
    : update.checking
      ? t("Checking the latest public release on GitHub.")
      : update.checkFailed
        ? t(
            "The latest release could not be confirmed. Check your connection and try again.",
          )
        : update.info?.status === "available"
          ? t(
              "WakeNote {version} is available. Install it to restart with the new version.",
              { version: String(update.info.latestVersion) },
            )
          : update.info?.status === "up_to_date"
            ? t("You're running the latest published version of WakeNote.")
            : update.info?.status === "ahead"
              ? t("Newer than the latest release.")
              : update.info?.status === "no_release"
                ? t("No public release is available yet.")
                : t(
                    "WakeNote automatically checks for new releases once a day.",
                  );

  const busy = update.checking || update.installing;
  const summary = useMemo(
    () => ({ label, tone, Icon, busy, open: () => setOpen(true) }),
    [Icon, busy, label, tone],
  );

  return (
    <UpdateContext value={summary}>
      {children}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!update.installing) setOpen(value);
        }}
      >
        <DialogContent showCloseButton={!update.installing}>
          <DialogHeader>
            <DialogTitle>{t("WakeNote updates")}</DialogTitle>
            <DialogDescription>{explanation}</DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 gap-3 overflow-y-auto">
            <div className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3.5 py-2.5">
              <span>
                {tx("Installed {version}", {
                  version: (
                    <strong>
                      v{update.info?.currentVersion ?? __APP_VERSION__}
                    </strong>
                  ),
                })}
              </span>
              <StatusBadge tone={tone}>{label}</StatusBadge>
            </div>
            {update.checkedAt && !update.checkFailed ? (
              <p className="text-muted-foreground">
                {t("Last checked {time}", {
                  // English keeps the date format of the Mac.
                  time: new Date(update.checkedAt).toLocaleString(
                    currentLanguage() === "ko" ? "ko-KR" : undefined,
                  ),
                })}
              </p>
            ) : null}
            {update.error ? (
              <p role="alert" className="text-destructive">
                {backendText(update.error)}
              </p>
            ) : null}
            {releaseError ? (
              <p role="alert" className="text-destructive">
                {backendText(releaseError)}
              </p>
            ) : null}
            {update.supported ? (
              <Button
                variant="link"
                className="justify-self-start p-0"
                disabled={update.installing}
                onClick={() => {
                  setReleaseError(null);
                  void openUpdateRelease(
                    update.info?.latestVersion ?? null,
                  ).catch((error) => setReleaseError(updateError(error)));
                }}
              >
                {t("View release on GitHub")}
              </Button>
            ) : null}
            {update.info?.status === "available" ? (
              <>
                {update.info.installReason ? (
                  <p>{backendText(update.info.installReason)}</p>
                ) : null}
                {blocker && !update.installing ? (
                  <p role="status">{backendText(blocker)}</p>
                ) : null}
                {!blocker && readiness?.stopsCapture && !update.installing ? (
                  <p className="text-muted-foreground">
                    {readiness.resumesCapture
                      ? t(
                          "Capture input pauses during the update and restarts when WakeNote reopens.",
                        )
                      : t(
                          "Capture input stops during the update. Start it again after WakeNote reopens.",
                        )}
                  </p>
                ) : null}
                {update.info.notes ? (
                  <details>
                    <summary>
                      {t("What's new in v{version}", {
                        version: String(update.info.latestVersion),
                      })}
                    </summary>
                    <pre className="mt-2 max-h-60 overflow-y-auto rounded-lg bg-muted p-3 font-sans text-sm whitespace-pre-wrap">
                      {update.info.notes}
                    </pre>
                  </details>
                ) : null}
              </>
            ) : null}
            {update.installing ? (
              <div>
                <p className="tabular-nums">
                  <span role="status">{progressLabel}</span>
                  {percent === null ? null : ` ${percent}%`}
                </p>
                {percent === null ? null : (
                  <Progress
                    aria-label={t("Update download")}
                    value={percent}
                    className="my-3"
                  />
                )}
                <p>
                  {t(
                    "WakeNote will reopen automatically. Your recordings and settings stay in place.",
                  )}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground">
                {t(
                  "Checks automatically once a day. Installation restarts the app.",
                )}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={
                !update.supported || update.checking || update.installing
              }
              onClick={() => void update.check()}
            >
              <RefreshCwIcon aria-hidden="true" />
              {t("Check again")}
            </Button>
            {update.info?.status === "available" ? (
              <Button
                disabled={
                  !update.info.canInstall ||
                  !readinessChecked ||
                  Boolean(blocker) ||
                  update.checkFailed ||
                  update.checking ||
                  update.installing
                }
                onClick={() => void update.install()}
              >
                <ArrowDownToLineIcon aria-hidden="true" />
                {update.installing ? progressLabel : t("Install & restart")}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </UpdateContext>
  );
}

/** The version and its update state, at the bottom of the main sidebar. */
export function AppUpdateButton() {
  const summary = useContext(UpdateContext);
  if (!summary) return null;
  const { label, tone, Icon, busy, open } = summary;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={open}
          aria-label={t("WakeNote v{version}: {label}. Open updates", {
            version: __APP_VERSION__,
            label,
          })}
          className="flex h-7 w-full items-center gap-2 rounded-md px-2.5 text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-focus max-[900px]:group-data-[rail=true]/sidebar:justify-center max-[900px]:group-data-[rail=true]/sidebar:px-0"
        >
          <span className={cn("tabular-nums", railHiddenClass)}>
            v{__APP_VERSION__}
          </span>
          <StatusBadge
            tone={tone}
            className={cn(
              "ml-auto max-[900px]:group-data-[rail=true]/sidebar:ml-0",
              tone === "primary"
                ? ""
                : "border-transparent bg-transparent px-0 font-normal",
            )}
          >
            <Icon
              className={busy ? "animate-spin" : undefined}
              aria-hidden="true"
            />
            <span className={railHiddenClass}>{label}</span>
          </StatusBadge>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">
        v{__APP_VERSION__} · {label}
      </TooltipContent>
    </Tooltip>
  );
}
