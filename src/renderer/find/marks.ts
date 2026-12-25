// What ⌘F found, marked in the page: highlights over the text, so nothing in it changes. Two panes can each have a find
// box open, so they share the highlights and each takes away only its own.

/** Marks every range as found, and `now` as the one gone to. The answer takes the marks away again. */
export function markFound(ranges: readonly AbstractRange[], now: AbstractRange | undefined): () => void {
  // jsdom has no highlights.
  if (!globalThis.CSS?.highlights) return () => undefined;
  const found = highlightOf("kd-found");
  const gone = highlightOf("kd-found-now");
  // Over the others, and over what else marks the same text.
  gone.priority = 1;
  for (const range of ranges) if (range !== now) found.add(range);
  if (now) gone.add(now);
  return () => {
    for (const range of ranges) found.delete(range);
    if (now) gone.delete(now);
  };
}

function highlightOf(name: string): Highlight {
  const had = CSS.highlights.get(name) ?? new Highlight();
  CSS.highlights.set(name, had);
  return had;
}
