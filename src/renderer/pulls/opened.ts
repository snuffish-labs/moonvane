// Which pull requests you have opened in the inbox (board V-PRs' "new" tag), kept in the page's own storage. Only
// those still in the inbox are kept, so the list never outgrows it.

const STORE = "kladler.pullsOpened";

export function readOpened(): Set<string> {
  const text = localStorage.getItem(STORE);
  if (text === null) return new Set();
  const data: unknown = JSON.parse(text);
  if (!Array.isArray(data)) throw new Error("The opened pull requests aren't a list");
  return new Set(data.filter((k): k is string => typeof k === "string"));
}

/** Keeps `opened`, less the pull requests no longer in the inbox (`inbox`, by key). */
export function writeOpened(opened: Set<string>, inbox: string[]): void {
  localStorage.setItem(STORE, JSON.stringify(inbox.filter((k) => opened.has(k))));
}
