import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { formatClock } from "@/lib/meeting-progress";

/** Running time since `since`. It ticks alone, so its row does not render. */
export function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="tabular-nums" title={t("Elapsed time")}>
      {formatClock(now - Date.parse(since))}
    </span>
  );
}
