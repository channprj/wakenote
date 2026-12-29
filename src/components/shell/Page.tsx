import { type ComponentProps, type ReactNode, useRef } from "react";
import { cn } from "@/lib/utils";
import { PageHeader } from "./PageHeader";

const WIDTHS = {
  /** Reading and settings: one column people read top to bottom. */
  narrow: "max-w-[760px]",
  /** Lists and overviews. */
  default: "max-w-[960px]",
  full: "max-w-none",
} as const;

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
  /** Fixed row under the header, such as filters or a week strip. */
  toolbar?: ReactNode;
  floating?: ReactNode;
  bodyRef?: React.Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  const pageRef = useRef<HTMLDivElement>(null);
  const column = cn("mx-auto w-full px-8 max-[900px]:px-5", WIDTHS[width]);
  return (
    <div
      ref={pageRef}
      data-slot={`${slot}-page`}
      className="group/page relative flex h-full min-h-0 animate-page-in flex-col"
    >
      <PageHeader
        leading={leading}
        title={title}
        meta={meta}
        actions={actions}
        className={column}
      />
      {toolbar ? (
        <div data-slot="page-toolbar" className={cn(column, "shrink-0 pb-3")}>
          {toolbar}
        </div>
      ) : null}
      <div
        ref={bodyRef}
        data-slot="page-body"
        tabIndex={-1}
        className="relative outline-none min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
        onScroll={(event) => {
          // Written to the DOM directly: scrolling must not render the page.
          if (event.target !== event.currentTarget) return;
          pageRef.current?.setAttribute(
            "data-scrolled",
            String(event.currentTarget.scrollTop > 4),
          );
        }}
      >
        <div className={cn(column, "pt-1", floating ? "pb-28" : "pb-12")}>
          {children}
        </div>
      </div>
      {floating ? (
        <div
          data-slot="page-floating"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-30 px-6 pb-5 *:pointer-events-auto"
        >
          {floating}
        </div>
      ) : null}
    </div>
  );
}
