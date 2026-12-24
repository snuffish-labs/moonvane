// What a review keeps in the page's own storage, so a reload or a quit loses none of it (docs/design/README.md: drafts
// are never lost): one list for each review, under a key of its own.

/** Every review's list in `store`, without what `is` says isn't one of its entries; throws when they can't be read. */
export function readLists<T>(store: string, is: (v: unknown) => v is T): Record<string, T[]> {
  const text = localStorage.getItem(store);
  if (text === null) return {};
  const data: unknown = JSON.parse(text);
  if (typeof data !== "object" || data === null) throw new Error("What was saved isn't a list for each review");
  const all: Record<string, T[]> = {};
  for (const [key, list] of Object.entries(data)) if (Array.isArray(list)) all[key] = list.filter(is);
  return all;
}

/** Keeps one review's list in `store`; an empty one forgets it. Throws when the page's storage refuses it. */
export function writeList<T>(store: string, is: (v: unknown) => v is T, key: string, list: T[]): void {
  const all = readLists(store, is);
  if (list.length === 0) delete all[key];
  else all[key] = list;
  localStorage.setItem(store, JSON.stringify(all));
}
