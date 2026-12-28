/** How many columns a line is indented, a tab to the next of the stops `tab` columns apart. */
export function indentOf(text: string, tab: number): number {
  let indent = 0;
  for (const c of text) {
    if (c === " ") indent++;
    else if (c === "\t") indent += tab - (indent % tab);
    else break;
  }
  return indent;
}

/** How far a line's wrapped rows sit in: 4ch past its own indentation. */
export const hangOf = (text: string, tab: number): string => `${indentOf(text, tab) + 4}ch`;

/**
 * How far each line's indent guides run: to its own indentation, and on an empty line to the lesser one of the lines
 * around it, so a guide runs through it.
 */
export function guidesOf(lines: readonly { text: string }[], tab: number): number[] {
  const own = lines.map(({ text }) => (text.trim() ? indentOf(text, tab) : null));
  return own.map((indent, i) => {
    if (indent !== null) return indent;
    const above = own.slice(0, i).findLast((n) => n !== null) ?? 0;
    const below = own.slice(i + 1).find((n) => n !== null) ?? 0;
    return Math.min(above, below);
  });
}
