class Highlight extends Set<Range> {
  constructor(...ranges: Range[]) {
    super(ranges);
  }
}

/** The browser's highlights, which jsdom has none of: what marks code looks for them each time it does. */
export function withHighlights(): void {
  Object.assign(globalThis, { CSS: { highlights: new Map() }, Highlight });
}

/** The code under a highlight, one range after the other in the page's order. */
const under = (name: string) =>
  ([...(CSS.highlights.get(name) ?? [])] as Range[])
    .sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b))
    .map(String);

/** The code marked as held, as while a comment is written on it, and the code marked quietly under a comment. */
export const markedCode = () => ({ held: under("kd-commenting"), quiet: under("kd-commented") });
