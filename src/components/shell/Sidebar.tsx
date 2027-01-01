import type { LucideIcon } from "lucide-react";
import {
  type ComponentProps,
  type ReactNode,
  useLayoutEffect,
  useRef,
} from "react";
import { cn } from "@/lib/utils";

/**
 * Left column shared by the main and settings navigation. The empty strip on
 * top holds the window buttons and drags the window. In a page narrower than
 * `rail` only the icons are left. The window buttons end 78pt from the left, so
 * the rail leaves them the same 18pt on both sides.
 */
export function Sidebar({
  rail = 900,
  label,
  children,
  footer,
}: {
  /** The same widths as the `rail` variant in theme.css. */
  rail?: 900 | 600;
  label: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      data-slot="app-sidebar"
      data-rail={rail}
      className="group/sidebar flex h-full w-56 shrink-0 flex-col border-r bg-sidebar rail:w-rail"
    >
      {/* The rail has no room beside the window buttons, so the button that
          hides it sits below them. */}
      <div
        data-tauri-drag-region="deep"
        className="h-title-bar shrink-0 rail:h-[calc(36*var(--pt)+--spacing(12))]"
      />
      <div className="more-below flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3">
        {children}
      </div>
      {footer ? <div className="shrink-0 px-3 pt-2 pb-3">{footer}</div> : null}
    </aside>
  );
}

/** Slides one highlight behind the active item instead of blinking between two. */
export function useNavHighlight<Element extends HTMLElement>(
  activeKey: string,
) {
  const listRef = useRef<Element>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const pill = pillRef.current;
    const active = listRef.current?.querySelector<HTMLElement>(
      '[data-active="true"]',
    );
    if (!pill) return;
    pill.style.opacity = active ? "1" : "0";
    if (!active) return;
    const place = (slides: boolean) => {
      if (!slides) pill.style.transition = "none";
      pill.style.transform = `translateY(${active.offsetTop}px)`;
      pill.style.height = `${active.offsetHeight}px`;
      if (!slides) {
        void pill.offsetTop;
        pill.style.transition = "";
      }
    };
    // A highlight that was nowhere yet appears in place.
    place(pill.style.transform !== "");
    if (typeof ResizeObserver === "undefined") return;
    // A change of density moves the items under it.
    const observer = new ResizeObserver(() => place(true));
    observer.observe(active);
    return () => observer.disconnect();
  }, [activeKey]);
  return { listRef, pillRef };
}

export function NavHighlight({ ref }: { ref: React.Ref<HTMLSpanElement> }) {
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className="absolute inset-x-0 top-0 rounded-md bg-foreground/8 opacity-0 transition-[transform,height] duration-180 ease-out-soft contrast-more:inset-ring contrast-more:inset-ring-control"
    />
  );
}

const itemClass =
  "group/nav relative flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm font-medium text-muted-foreground transition-colors outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-focus data-[active=true]:text-foreground rail:justify-center rail:px-0";

export function NavItem({
  icon: Icon,
  label,
  active,
  trailing,
  className,
  ...props
}: ComponentProps<"button"> & {
  icon: LucideIcon;
  label: string;
  active: boolean;
  trailing?: ReactNode;
}) {
  return (
    <button
      type="button"
      data-active={active}
      aria-label={label}
      className={cn(itemClass, className)}
      {...props}
    >
      <Icon
        aria-hidden="true"
        className="size-4 shrink-0 transition-colors group-data-[active=true]/nav:text-primary"
      />
      <span className="min-w-0 flex-1 truncate rail:hidden">{label}</span>
      {trailing}
    </button>
  );
}
