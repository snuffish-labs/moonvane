/** How many columns a line is indented, a tab to the next of the browser's 8ch stops. */
export function indentOf(text: string): number {
  let indent = 0;
  for (const c of text) {
    if (c === " ") indent++;
    else if (c === "\t") indent += 8 - (indent % 8);
    else break;
  }
  return indent;
}

/**
 * How far each line's indent guides run: to its own indentation, and on an empty line to the lesser one of the lines
 * around it, so a guide runs through it.
 */
export function guidesOf(lines: readonly { text: string }[]): number[] {
  const own = lines.map(({ text }) => (text.trim() ? indentOf(text) : null));
  return own.map((indent, i) => {
    if (indent !== null) return indent;
    const above = own.slice(0, i).findLast((n) => n !== null) ?? 0;
    const below = own.slice(i + 1).find((n) => n !== null) ?? 0;
    return Math.min(above, below);
  });
}
