import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { cn } from "@/lib/utils";
import { PageHeader } from "./PageHeader";

const WIDTHS = {
  /** Reading and settings: one column people read top to bottom. */
  narrow: "[--column:760px]",
  /** Lists and overviews. */
  default: "[--column:960px] compact:[--column:1200px]",
  full: "[--column:100%]",
} as const;

/** Half of this would go to a fixed header and toolbar. */
const SHORT_PAGE = "(height < 480px)";

function useShortPage(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia?.(SHORT_PAGE);
      query?.addEventListener("change", changed);
      return () => query?.removeEventListener("change", changed);
    },
    () => window.matchMedia?.(SHORT_PAGE).matches ?? false,
    () => false,
  );
}

/**
 * Frame of every screen: fixed header, one scrolling body, optional footer that
 * floats over the end of the body (players, selection bars).
 */
export function Page({
  slot,
  width = "default",
  leading,
  title,
  meta,
  actions,
  toolbar,
  floating,
  bodyRef,
  children,
}: Pick<
  ComponentProps<typeof PageHeader>,
  "leading" | "title" | "meta" | "actions"
> & {
  slot: string;
  width?: keyof typeof WIDTHS;
  /**
   * Row under the header, such as filters or a week strip. It scrolls with the
   * body when large text leaves only a few lines for it.
   */
  toolbar?: ReactNode;
  floating?: ReactNode;
  bodyRef?: React.Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  const pageRef = useRef<HTMLDivElement>(null);
  const shortPage = useShortPage();
  const column = cn(
    "mx-auto w-full max-w-(--column) px-(--gutter) [--gutter:--spacing(8)] max-[900px]:[--gutter:--spacing(5)] narrow:[--gutter:--spacing(4)]",
    WIDTHS[width],
  );

  // Page Down, Space and the arrow keys scroll what has focus. A page chosen
  // with the mouse or a shortcut would leave it on the document, which does not
  // scroll.
  useEffect(() => {
    if (document.activeElement !== document.body) return;
    pageRef.current
      ?.querySelector<HTMLElement>('[data-slot="page-body"]')
      ?.focus({ preventScroll: true });
  }, [slot]);

  return (
    <div
      ref={pageRef}
      data-slot={`${slot}-page`}
      className="group/page relative flex h-full min-h-0 flex-col"
    >
      {/* Reserves the same room for a scroll bar as the body, so both columns
          line up when macOS always shows scroll bars. */}
      <div
        data-slot="page-top"
        className="shrink-0 overflow-hidden border-b border-transparent transition-colors [scrollbar-gutter:stable] group-data-[scrolled=true]/page:border-border"
      >
        <PageHeader
          leading={leading}
          title={title}
          meta={meta}
          actions={actions}
          // In line with the body, unless the window buttons are in the way.
          className={cn(
            column,
            "pl-[max(var(--gutter),var(--title-inset,0px)-max(0px,(100%-var(--column))/2))]",
          )}
        />
        {toolbar && !shortPage ? (
          <div
            data-slot="page-toolbar"
            className={cn(column, "pb-3 compact:pb-2")}
          >
            {toolbar}
          </div>
        ) : null}
      </div>
      <div
        ref={bodyRef}
        data-slot="page-body"
        tabIndex={-1}
        className={cn(
          "relative outline-none min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-gutter:stable]",
          // What gets the focus scrolls clear of the bar.
          floating && "scroll-pb-32",
        )}
        onScroll={(event) => {
          // Written to the DOM directly: scrolling must not render the page.
          if (event.target !== event.currentTarget) return;
          pageRef.current?.setAttribute(
            "data-scrolled",
            String(event.currentTarget.scrollTop > 4),
          );
        }}
      >
        <div
          className={cn(
            column,
            "pt-1 compact:pt-0",
            floating ? "pb-36" : "pb-12 compact:pb-8",
          )}
        >
          {toolbar && shortPage ? (
            <div data-slot="page-toolbar" className="pb-3 compact:pb-2">
              {toolbar}
            </div>
          ) : null}
          {children}
        </div>
      </div>
      {floating ? (
        <div
          data-slot="page-floating"
          // The fade hides the lines that would show cut in half under the bar.
          // It stays clear of the scroll bar.
          className="pointer-events-none absolute inset-x-0 bottom-0 z-30 px-6 pb-5 before:absolute before:right-2.5 before:bottom-0 before:left-0 before:-z-10 before:h-11 before:bg-linear-to-t before:from-background before:from-45% before:to-transparent *:pointer-events-auto max-[900px]:px-5 narrow:px-3 narrow:pb-3"
        >
          {floating}
        </div>
      ) : null}
    </div>
  );
}
