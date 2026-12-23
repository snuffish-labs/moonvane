/** The browser's highlights, which jsdom has none of. A module that draws them needs it before the page renders. */
export function withHighlights(): void {
  Object.assign(globalThis, { CSS: { highlights: new Map() }, Highlight: class extends Set<Range> {} });
}

/** The code under a highlight, one range after the other in the page's order. */
const under = (name: string) =>
  [...(CSS.highlights.get(name) ?? [])]
    .map((range) => range as Range)
    .sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b))
    .map(String);

/** The code marked as held, as while a comment is written on it, and the code marked quietly under a comment. */
export const markedCode = () => ({ held: under("kd-commenting"), quiet: under("kd-commented") });
