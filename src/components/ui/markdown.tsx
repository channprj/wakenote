import { CheckIcon } from "lucide-react";
import { memo } from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { t, useLanguage } from "@/i18n";
import { cn } from "@/lib/utils";

const TYPOGRAPHY = [
  "text-md prose-text select-text *:first:mt-0 *:last:mb-0",
  // Prose keeps a readable measure; tables and code may use the full column.
  "[&>:is(p,ul,ol,blockquote,h1,h2,h3,h4,h5,h6)]:max-w-[68ch]",
  "[&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold [&_:is(h1,h2,h3,h4,h5,h6)]:text-balance",
  "[&_h1]:mt-11 [&_h1]:mb-3 [&_h1]:text-xl [&_h1]:tracking-[-0.014em]",
  "[&>h1:first-child]:mb-4 [&>h1:first-child]:text-2xl",
  "[&_h2]:mt-8 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:tracking-[-0.012em]",
  "[&_h3]:mt-6 [&_h3]:mb-1.5 [&_h3]:text-md",
  "[&_:is(h4,h5,h6)]:mt-5 [&_:is(h4,h5,h6)]:mb-1 [&_:is(h4,h5,h6)]:text-sm",
  "[&_h1+h2]:mt-4 [&_h2+h3]:mt-3",
  "[&_p]:my-3.5 [&_strong]:font-semibold",
  "[&_:is(ul,ol)]:my-3.5 [&_:is(ul,ol)]:pl-6 [&_li_:is(ul,ol)]:my-1.5",
  "[&_ul]:list-disc [&_ul_ul]:list-[circle] [&_ol]:list-decimal",
  "[&_li]:my-1.5 [&_li]:pl-1 [&_li>p]:my-1.5 [&_li]:marker:text-muted-foreground [&_li]:marker:tabular-nums",
  "[&_ul.contains-task-list]:list-none [&_ul.contains-task-list]:pl-0",
  "[&_li.task-list-item]:relative [&_li.task-list-item]:pl-7",
  "[&_li.task-list-item:has([aria-checked=true])]:text-muted-foreground",
  "[&_blockquote]:my-5 [&_blockquote]:border-l-2 [&_blockquote]:border-foreground/20 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground",
  "[&_hr]:my-9 [&_hr]:border-border",
  "[&_a]:text-primary [&_a]:underline [&_a]:decoration-primary/40 [&_a]:underline-offset-3 [&_a:hover]:decoration-primary",
  "[&_code]:rounded-sm [&_code]:bg-foreground/7 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.86em]",
  "[&_pre]:my-5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted/60 [&_pre]:px-4 [&_pre]:py-3.5 [&_pre]:text-sm [&_pre]:break-normal [&_pre]:wrap-normal",
  "[&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-xs/5",
];

const TABLE = cn(
  "my-5 overflow-x-auto wrap-normal outline-none focus-visible:ring-2 focus-visible:ring-focus",
  "[&_:is(th,td)]:border-b [&_:is(th,td)]:pr-6 [&_:is(th,td)]:pl-0 [&_:is(th,td):last-child]:pr-0",
  "[&_th]:border-foreground/20 [&_th]:bg-transparent [&_th]:py-2 [&_th]:align-bottom [&_th]:text-xs [&_th]:font-medium [&_th]:whitespace-nowrap [&_th]:text-muted-foreground [&_th:not([style])]:text-left",
  "[&_td]:border-border [&_td]:py-2.5 [&_td]:align-top",
);

const COMPONENTS: Components = {
  // Generated images can encode private transcript text in their URL.
  // Keep their description without making an automatic network request.
  img: ({ alt }) => <span>{alt}</span>,
  // The page never scrolls sideways, so a wide table scrolls in its own box,
  // which takes focus to let the keyboard scroll it.
  table: ({ node: _node, ...props }) => (
    <div
      role="region"
      aria-label={t("Table")}
      tabIndex={0}
      data-slot="markdown-table"
      className={TABLE}
    >
      <table className="w-full text-sm" {...props} />
    </div>
  ),
  // Never navigate the app window away from the report.
  a: ({ node: _node, ...props }) => (
    <a {...props} target="_blank" rel="noreferrer noopener" />
  ),
  // A read-only task mark; a disabled checkbox would be too faint to read.
  input: ({ checked }) => (
    <span
      role="checkbox"
      aria-checked={Boolean(checked)}
      aria-disabled="true"
      aria-label={checked ? t("Done") : t("To do")}
      className={cn(
        "absolute top-[calc((var(--text-md--line-height)-var(--spacing)*4)/2)] left-0 grid size-4 place-items-center rounded-[4px] border",
        checked
          ? "border-primary bg-primary text-primary-foreground"
          : "border-control",
      )}
    >
      {checked ? <CheckIcon className="size-3.5" /> : null}
    </span>
  ),
};

type HtmlElement = NonNullable<ExtraProps["node"]>;

const TIME = /(\[\d+:\d{2}(?::\d{2})?\])/;

/** Puts each `[4:16]` in a `time` element. Code and links stay as they are. */
function wrapTimes(parent: Pick<HtmlElement, "children">) {
  parent.children = parent.children.flatMap(
    (child): HtmlElement["children"] => {
      if (child.type === "text") {
        return child.value.split(TIME).map((value, index) => {
          const text = { type: "text", value } as const;
          return index % 2 === 0
            ? text
            : {
                type: "element",
                tagName: "time",
                properties: {},
                children: [text],
              };
        });
      }
      if (child.type === "element" && !/^(?:a|code)$/.test(child.tagName)) {
        wrapTimes(child);
      }
      return [child];
    },
  );
}
const TIMES = [() => wrapTimes];

/**
 * Renders a generated report body as a document at the reading size.
 *
 * Raw HTML stays escaped (no `rehype-raw`): report bodies are model output and
 * are not trusted. Parsing a long report takes several frames, so it happens only
 * when the text changes.
 */
export const MarkdownDocument = memo(function MarkdownDocument({
  content,
  time,
  className,
  ...props
}: {
  content: string;
  /** Shows each `[4:16]` in the text. */
  time?: Components["time"];
} & Omit<React.ComponentProps<"div">, "children">) {
  useLanguage();
  return (
    <div
      data-slot="markdown-document"
      className={cn(TYPOGRAPHY, className)}
      {...props}
    >
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={time && TIMES}
        components={{ ...COMPONENTS, time }}
      >
        {content}
      </Markdown>
    </div>
  );
});
