// Which file of a review a place in its diffs is in, and where a file stands there. What the article says to a screen
// reader (its label) is for people; the code goes by its `data-path`.

const FILE = ".kd-review-file";

/** The path of the file `el` is in, or null outside the files. */
export const pathAt = (el: Element | null | undefined): string | null =>
  el?.closest<HTMLElement>(FILE)?.dataset.path ?? null;

/** The article of the file at `path` in `pane`, if that draws it. */
export const articleOf = (pane: ParentNode | null | undefined, path: string): HTMLElement | undefined =>
  [...(pane?.querySelectorAll<HTMLElement>(FILE) ?? [])].find((article) => article.dataset.path === path);
