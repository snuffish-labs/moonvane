import { cursorWords, useCursor } from "./code-field.js";

/** Where the cursor is in a review's code, at the right of the status bar: `Ln 37, Col 12`. Nothing outside code. */
export function CursorPlace() {
  const words = useCursor(cursorWords);
  return words && <span className="kd-window-cursor">{words}</span>;
}
