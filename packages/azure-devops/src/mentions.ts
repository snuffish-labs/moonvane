// Who a text names. Browser-safe: the sheet shows the same people that main then sends.

/** Someone a comment names, by their id in the organization. Azure DevOps sends them an email. */
export type Mention = { id: string; name: string };

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every `@` and a name among `people`, the longest name first so `@Anna L.` isn't `@Anna`. */
export function namesIn(people: readonly Mention[]): RegExp {
  const names = people.map((p) => p.name).sort((a, b) => b.length - a.length);
  // An address such as sam@shop.example names nobody, and @Anna-Lena isn't Anna.
  return new RegExp(`(?<![\\p{L}\\p{N}])@(${names.map(literal).join("|") || "(?!)"})(?![-_'’]?[\\p{L}\\p{N}])`, "gu");
}

/** The people among `people` that `text` names, each once. A name that two of them have names neither. */
export function mentionsIn(text: string, people: readonly Mention[]): Mention[] {
  const named = new Set([...text.matchAll(namesIn(people))].map(([, name]) => name));
  const alone = (p: Mention) => people.every((other) => other.id === p.id || other.name !== p.name);
  return people.filter((p) => alone(p) && named.delete(p.name));
}
