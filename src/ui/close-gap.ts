// CSS cuts a name's start at a whole letter but keeps its box as wide as it was, which leaves up to a letter's width
// before the ending (`UpdateHar… dpoint.cs`). This makes the box as wide as what is left in it.

/** The least of a start that shows, however little room there is. */
const LEAST = 3;

let canvas: CanvasRenderingContext2D | null = null;

function widthOfEllipsis(el: Element): number {
  canvas ??= document.createElement("canvas").getContext("2d");
  if (!canvas) throw new Error("No canvas to measure text with");
  canvas.font = getComputedStyle(el).font;
  return canvas.measureText("…").width;
}

/** The text in `el` that its first `letters` end in, and where: a filter's marks split a name into several. */
function placeOf(el: Element, letters: number): [Node, number] {
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let left = letters;
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    const { length } = text.textContent ?? "";
    if (left <= length) return [text, left];
    left -= length;
  }
  throw new Error(`The name has no ${letters} letters`);
}

/** How wide `start` is with the letters that fit it and the ellipsis; null when it holds all of its text. */
function cutWidth(start: HTMLElement): number | null {
  const range = document.createRange();
  range.selectNodeContents(start);
  const room = start.getBoundingClientRect().width;
  if (range.getBoundingClientRect().width <= room) return null;
  const ellipsis = widthOfEllipsis(start);
  const upTo = (letters: number) => {
    range.setEnd(...placeOf(start, letters));
    return range.getBoundingClientRect().width + ellipsis;
  };
  let letters = start.textContent?.length ?? 0;
  while (letters > LEAST && upTo(letters) > room) letters--;
  const width = upTo(letters);
  // Up to a whole pixel, so rounding doesn't cost a letter, but never past the room, which would cut the ending.
  return width > room ? width : Math.min(Math.ceil(width), room);
}

/** All at once, so dragging the list's edge lays the page out once for reading and once for what it writes. */
function closeGaps(names: Element[]) {
  const starts = names.flatMap((name) => [...name.querySelectorAll<HTMLElement>(".kd-cut-start")]);
  for (const start of starts) start.style.flex = "";
  const widths = starts.map(cutWidth);
  starts.forEach((start, i) => {
    const width = widths[i];
    if (typeof width === "number") start.style.flex = `0 0 ${width}px`;
  });
}

// jsdom has no layout to observe.
const sizes =
  typeof ResizeObserver === "undefined" ? null : new ResizeObserver((all) => closeGaps(all.map((e) => e.target)));

/** A ref for a name's box (`.kd-cut`): closes the gap now and whenever the box gets more or less room. */
export function closeGap(name: Element | null) {
  if (!name) return;
  sizes?.observe(name);
  return () => sizes?.unobserve(name);
}
