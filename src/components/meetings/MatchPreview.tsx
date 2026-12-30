import { matchPreview } from "@/lib/transcript-reading";

/** The first match of `words` in `text`, marked, with a little text around it. */
export function MatchPreview({ text, words }: { text: string; words: string }) {
  const preview = matchPreview(text, words);
  if (!preview) return null;
  return (
    <>
      {preview.before}
      <mark>{preview.match}</mark>
      {preview.after}
    </>
  );
}
