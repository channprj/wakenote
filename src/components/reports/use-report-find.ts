import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
import { focusPassage, passageInView } from "@/components/meetings/passage";
import { useFind } from "@/components/meetings/use-find";
import { scrollToRead } from "@/components/meetings/use-follow-playback";
import type { TranscriptLine, TranscriptMatch } from "@/lib/meeting-transcript";

/** A paragraph, list item, or cell. No match crosses its edge. */
interface TextBlock extends TranscriptLine {
  nodes: Text[];
}

export const BLOCK = "p, li, h1, h2, h3, h4, h5, h6, th, td, pre, blockquote";

/** Styles for the marks below, on the element around the text. */
export const REPORT_MATCHES =
  "[&_*::highlight(report-match)]:bg-warning/32 [&_*::highlight(report-match)]:text-foreground [&_*::highlight(report-match-current)]:bg-primary [&_*::highlight(report-match-current)]:text-primary-foreground";

/**
 * Find for rendered Markdown. The marks are CSS highlights over the text, so
 * React's elements stay as they are.
 */
export function useReportFind(
  text: RefObject<HTMLElement | null>,
  body: RefObject<HTMLElement | null>,
  content: string | null,
) {
  const [blocks, setBlocks] = useState<TextBlock[]>([]);
  useLayoutEffect(() => setBlocks(textBlocks(text.current)), [content, text]);

  const find = useFind(
    blocks,
    (match, stepped) => {
      const range = rangeOf(blocks, match);
      scrollSideways(range);
      if (body.current) scrollToRead(body.current, range);
      // A selection takes the keyboard from the field, so it waits until the
      // reader is done typing.
      if (stepped && !canHighlight()) {
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(range);
      }
    },
    (match) => {
      const block =
        match &&
        blocks[match.line].nodes[0].parentElement?.closest<HTMLElement>(BLOCK);
      if (block) focusPassage(block);
      else if (body.current) focusPassage(passageInView(body.current, BLOCK));
    },
  );

  const { matches, current } = find;
  useEffect(() => {
    if (!current || !canHighlight()) return;
    const mark = new Highlight(rangeOf(blocks, current));
    mark.priority = 1;
    CSS.highlights.set("report-match-current", mark);
    CSS.highlights.set(
      "report-match",
      new Highlight(...matches.map((match) => rangeOf(blocks, match))),
    );
    return () => {
      CSS.highlights.delete("report-match-current");
      CSS.highlights.delete("report-match");
    };
  }, [blocks, current, matches]);

  return find;
}

/** WebKit has it from macOS 14.2 on. */
function canHighlight() {
  return typeof Highlight !== "undefined";
}

function textBlocks(root: HTMLElement | null): TextBlock[] {
  if (!root) return [];
  const blocks: TextBlock[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let last: Element | null | undefined;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const element = node.parentElement!.closest(BLOCK);
    if (element !== last) {
      last = element;
      blocks.push({ index: blocks.length, startMs: null, text: "", nodes: [] });
    }
    const block = blocks[blocks.length - 1];
    // A line break in the Markdown reads as a space.
    block.text += node.data.replace(/\s/g, " ");
    block.nodes.push(node);
  }
  return blocks;
}

function rangeOf(
  blocks: readonly TextBlock[],
  { line, start, end }: TranscriptMatch,
): Range {
  const range = document.createRange();
  let from = 0;
  for (const node of blocks[line].nodes) {
    const to = from + node.length;
    if (start >= from && start < to) range.setStart(node, start - from);
    if (end > from && end <= to) range.setEnd(node, end - from);
    from = to;
  }
  return range;
}

/** Wide tables and code scroll in their own box. */
function scrollSideways(range: Range) {
  const box = range.startContainer.parentElement?.closest(
    '[data-slot="markdown-table"], pre',
  );
  if (!box) return;
  const match = range.getBoundingClientRect();
  const { left, right } = box.getBoundingClientRect();
  if (match.left < left || match.right > right) {
    box.scrollLeft += match.left - left - box.clientWidth / 4;
  }
}
