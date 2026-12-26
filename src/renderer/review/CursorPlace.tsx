import { cursorWords, useCursor } from "../code/code-field.js";
import { wholeFileWords } from "./whole-file.js";

/** Where the cursor is in a review's code or a whole file, at the right of the status bar: `Ln 37, Col 12`. Nothing outside code. */
export function CursorPlace() {
  const words = useCursor(() => cursorWords() ?? wholeFileWords());
  return words && <span className="kd-window-cursor">{words}</span>;
}
