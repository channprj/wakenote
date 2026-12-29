import { type ReactNode, useEffect, useState } from "react";

/** Longer than the height transition in the `disclosure` utility. */
const CLOSE_MS = 260;

/**
 * Details that open under a row. The content is built on the first open and
 * dropped after closing, so a long list holds only what is visible.
 */
export function Disclosure({
  id,
  open,
  children,
}: {
  id: string;
  open: boolean;
  children: ReactNode;
}) {
  const [kept, setKept] = useState(false);
  // Applied one frame after the content exists; a new grid row has no height
  // to grow from.
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (open) {
      setKept(true);
      const frame = window.requestAnimationFrame(() => setExpanded(true));
      return () => window.cancelAnimationFrame(frame);
    }
    setExpanded(false);
    const timer = window.setTimeout(() => setKept(false), CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  if (!open && !kept) return null;
  return (
    <div id={id} className="disclosure" data-open={expanded} inert={!open}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
