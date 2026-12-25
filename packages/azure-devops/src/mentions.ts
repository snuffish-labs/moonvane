// Who a text names. Browser-safe: the sheet shows the same people that main then sends.

/** Someone a comment can name, by their id in the organization. Azure DevOps sends them an email. */
export type Person = { id: string; name: string };

/** Someone a text names, and where its `@` stands. */
export type Mention = Person & { at: number };

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every `@` and a name among `people`, in capitals or not, the longest name first so `@Anna L.` isn't `@Anna`. */
function namesIn(people: readonly Person[]): RegExp {
  const names = people.map((p) => p.name).sort((a, b) => b.length - a.length);
  // An address such as sam@shop.example names nobody, and @Anna-Lena isn't Anna.
  return new RegExp(`(?<![\\p{L}\\p{N}])@(${names.map(literal).join("|") || "(?!)"})(?![-_'’]?[\\p{L}\\p{N}])`, "giu");
}

/**
 * Every place where `text` names one of `people`, in order, by the name as it is written there. A name that two of them
 * have names neither.
 */
export function mentionsIn(text: string, people: readonly Person[]): Mention[] {
  return [...text.matchAll(namesIn(people))].flatMap(({ 1: name = "", index }) => {
    const [found, ...others] = people.filter((p) => p.name.toLowerCase() === name.toLowerCase());
    if (!found || others.some((p) => p.id !== found.id)) return [];
    return [{ id: found.id, name, at: index }];
  });
}

/** A number after `#` or `!`, and where its sign stands. */
export type Reference = { sign: "#" | "!"; id: number; at: number };

/** Every item (`#12`) and pull request (`!12`) that `text` may link, in order, but for one in a person's name. */
export function referencesIn(text: string, mentions: readonly Mention[]): Reference[] {
  // Only as a word of its own: C#7, page#12 and #12a are no numbers of anything.
  return [...text.matchAll(/(?<=^|[\s([{"'])([#!])([1-9]\d{0,9})(?![\p{L}\p{N}_-]|[.,]\d)/gu)].flatMap((found) => {
    const { index: at } = found;
    if (mentions.some((m) => at > m.at && at <= m.at + m.name.length)) return [];
    return [{ sign: found[1] === "#" ? "#" : "!", id: Number(found[2]), at }];
  });
}
