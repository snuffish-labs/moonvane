/** `query` as literal text, in any case. A regular expression, since lower-casing can change how long a text is. */
export const literally = (query: string): RegExp => new RegExp(escaped(query), "giu");

/**
 * The same for text a page shows: a space in it is any white space, over a line break too unless the text `keepsLines`,
 * as code does.
 */
export const asShown = (query: string, keepsLines: boolean): RegExp =>
  new RegExp(escaped(query).replace(/\s+/g, keepsLines ? "[^\\S\\n]+" : "\\s+"), "giu");

const escaped = (query: string) => query.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/** What the find box says isn't searched, so its count is never quietly wrong; null for nothing. */
export function leftOutOf(names: readonly string[]): string | null {
  const said = new Intl.ListFormat("en").format(names);
  return said === "" ? null : `${said[0]?.toUpperCase()}${said.slice(1)} aren't searched.`;
}
