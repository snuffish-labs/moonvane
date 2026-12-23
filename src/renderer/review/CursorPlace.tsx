import { useEffect, useState } from "react";
import { cursorWords } from "./code-field.js";

/** Where the cursor is in a review's code, at the right of the status bar: `Ln 37, Col 12`. Nothing outside code. */
export function CursorPlace() {
  const [words, setWords] = useState(cursorWords);
  useEffect(() => {
    // focusout comes before the next element has the focus.
    const look = () => queueMicrotask(() => setWords(cursorWords()));
    const moves = ["selectionchange", "focusin", "focusout"];
    for (const type of moves) document.addEventListener(type, look);
    return () => {
      for (const type of moves) document.removeEventListener(type, look);
    };
  }, []);
  return words && <span className="kd-window-cursor">{words}</span>;
}
