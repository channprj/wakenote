import { useEffect, useRef, useState } from "react";

/**
 * Lets a slider move freely and saves once, when it is released. A new `value`
 * from outside moves the slider unless the user is holding it.
 */
export function useSliderDraft(
  value: number,
  onCommit: (value: number) => void,
) {
  const [draft, setDraft] = useState(value);
  const holding = useRef(false);
  useEffect(() => {
    if (!holding.current) setDraft(value);
  }, [value]);
  const release = () => {
    holding.current = false;
  };
  return {
    draft,
    sliderProps: {
      value: [draft],
      onPointerDown: () => {
        holding.current = true;
      },
      onPointerUp: release,
      onPointerCancel: () => {
        release();
        setDraft(value);
      },
      onValueChange: ([next]: number[]) => setDraft(next),
      onValueCommit: ([next]: number[]) => {
        release();
        if (next !== value) onCommit(next);
      },
    },
  };
}
