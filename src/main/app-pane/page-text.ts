// The app's page as text for Claude: what a screen reader finds on it, one thing a line, each with the number that
// Claude names it by when it uses the page.

/** A node of Chromium's accessibility tree, as far as it is used here. */
export interface AxNode {
  nodeId: string;
  ignored: boolean;
  role?: { value?: unknown };
  name?: { value?: unknown };
  value?: { value?: unknown };
  properties?: { name: string; value: { value?: unknown } }[];
  childIds?: string[];
  backendDOMNodeId?: number;
}

export interface PageText {
  text: string;
  /** Each thing's name by its number. */
  names: ReadonlyMap<number, string>;
  /** The numbers of those that are only words, as a label's or a button's own. */
  words: ReadonlySet<number>;
}

/** The most of a page Claude gets at once. */
const MOST_CHARS = 25_000;

const FRAMES = new Set(["none", "generic", "LabelText", "MenuListPopup", "RootWebArea"]);
const isText = (role: string) => role === "StaticText";

/** What a thing's state adds to its line. */
const STATES: Record<string, (value: unknown) => string | null> = {
  level: (value) => `level ${value}`,
  checked: (value) => (value === "true" ? "checked" : value === "mixed" ? "partly checked" : "not checked"),
  pressed: (value) => (value === "true" ? "pressed" : "not pressed"),
  expanded: (value) => (value === true ? "open" : "closed"),
  selected: (value) => (value === true ? "selected" : null),
  disabled: (value) => (value === true ? "disabled" : null),
  invalid: (value) => (value === "true" ? "invalid" : null),
  focused: (value) => (value === true ? "has the keyboard" : null),
};

const wordOf = (said: { value?: unknown } | undefined) =>
  String(said?.value ?? "")
    .replace(/\s+/g, " ")
    .trim();

const unspaced = (words: string) => words.replace(/\s/g, "");

interface Line {
  depth: number;
  role: string;
  name: string;
  text: string;
}

/** What a node says of itself after its role and name. */
function detailsOf({ properties = [], value }: AxNode, name: string): string[] {
  const holds = wordOf(value);
  return [
    ...(holds && holds !== name ? [`holds ${JSON.stringify(holds)}`] : []),
    ...properties.flatMap((its) => STATES[its.name]?.(its.value.value) ?? []),
  ];
}

/** Whether a node only holds others, and says nothing of its own. */
const isFrame = (node: AxNode, role: string) =>
  node.ignored || role === "RootWebArea" || (FRAMES.has(role) && wordOf(node.name) === "");

/** What is found on the way down the tree: `PageText`'s `names` and `words`. */
type Found = { names: Map<number, string>; words: Set<number> };

function note({ names, words }: Found, number: number | undefined, name: string, role: string): void {
  if (number === undefined) return;
  names.set(number, name);
  if (isText(role)) words.add(number);
}

/** The lines of a node and what it holds, top to bottom; puts each in `found`. */
function linesOf(node: AxNode, depth: number, byId: Map<string, AxNode>, found: Found): Line[] {
  const role = String(node.role?.value ?? "generic");
  if (role === "InlineTextBox") return [];
  const inside = (at: number) =>
    (node.childIds ?? []).flatMap((id) => {
      const child = byId.get(id);
      return child ? linesOf(child, at, byId, found) : [];
    });
  if (isFrame(node, role)) return inside(depth);
  const within = isText(role) ? [] : inside(depth + 1);
  const holds = wordOf(node.value) !== "";
  const alone = !holds && within.every((line) => isText(line.role));
  const words = alone ? within.map((line) => line.name).join(" ") : "";
  const name = wordOf(node.name) || words;
  // Words are said once: as the name of what holds them, or as what a field holds.
  const isSaid = holds || (alone && unspaced(words) === unspaced(name));
  const number = node.backendDOMNodeId;
  note(found, number, name, role);
  const said = [
    isText(role) ? "text" : role,
    ...(name ? [JSON.stringify(name)] : []),
    ...(number === undefined ? [] : [`[${number}]`]),
    ...detailsOf(node, name),
  ];
  const own = { depth, role, name, text: said.join(" ") };
  return [own, ...(isSaid ? within.filter((line) => !isText(line.role)) : within)];
}

/** The page's text, top to bottom, cut when it is long. */
export function pageText(nodes: readonly AxNode[]): PageText {
  const found: Found = { names: new Map(), words: new Set() };
  const [root] = nodes;
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const lines = (root ? linesOf(root, 0, byId, found) : []).map(({ depth, text }) => "  ".repeat(depth) + text);
  const text = lines.join("\n");
  if (text === "") return { text: "The page is empty.", ...found };
  if (text.length <= MOST_CHARS) return { text, ...found };
  const cut = text.slice(0, text.lastIndexOf("\n", MOST_CHARS));
  const left = lines.length - cut.split("\n").length;
  return { text: `${cut}\n(${left} more lines of the page aren't shown)`, ...found };
}
