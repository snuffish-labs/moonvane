// What a session is called where its whole name is too much: in a coordinator's wake, and in the window's words about it.

const MOST = 60;

/** The work item's number a session's name starts with; the whole name, on one line, of one without. */
export function shortName(name: string): string {
  const line = name.replace(/\s+/g, " ").trim();
  return /^#\d+/.exec(name)?.[0] ?? (line.length > MOST ? `${line.slice(0, MOST - 1)}…` : line);
}
