// Syntax colours for the Review tab's lines (plan step 6b3), without a highlighter library (decision 0010). Each line
// is read on its own, so a comment or string that spans lines is coloured only on its first line.

import type { CodeRole } from "../../ui/components/Diff.js";

export type Token = { text: string; role?: CodeRole };

type Family = "c" | "hash";

const FAMILIES: Record<string, Family> = {
  ts: "c",
  tsx: "c",
  js: "c",
  jsx: "c",
  mjs: "c",
  cjs: "c",
  cts: "c",
  mts: "c",
  json: "c",
  css: "c",
  rs: "c",
  go: "c",
  java: "c",
  kt: "c",
  swift: "c",
  c: "c",
  h: "c",
  cpp: "c",
  cs: "c",
  py: "hash",
  sh: "hash",
  bash: "hash",
  zsh: "hash",
  rb: "hash",
  yml: "hash",
  yaml: "hash",
  toml: "hash",
};

const KEYWORDS = new Set(
  (
    "abstract as async await break case catch class const continue def default del do elif else enum export " +
    "extends false fn for from func function go if impl implements import in interface is let match mod new nil " +
    "None not null or package pass private protected pub public raise readonly return self static struct super " +
    "switch this throw true True False try type typeof undefined use var void while with yield"
  ).split(" "),
);

// One alternation, tried at each position: the first group that matches names the token's role.
const C_RULES =
  /(\/\/.*|\/\*.*?(?:\*\/|$))|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?)|(\b(?:0x[\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b)|(<\/?)([A-Z][\w.]*|[a-z][\w-]*)|([A-Za-z_$][\w$-]*)(?=\s*=[^=>])|([A-Za-z_$][\w$]*)|((?:[{}()[\];,.>=+\-*/!&|?:%^~]|<(?![/A-Za-z]))+)/gy;
const HASH_RULES =
  /(#.*)|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?)|(\b\d[\d_]*(?:\.\d+)?\b)|()()()([A-Za-z_][\w]*)|((?:[{}()[\];,.>=+\-*/!&|?:%^~]|<(?![/A-Za-z]))+)/gy;

/** The language family of a path, by its extension; null for files shown without colours (Markdown, text). */
export function familyOf(path: string): Family | null {
  return FAMILIES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? null;
}

export function tokenize(line: string, family: Family | null): Token[] {
  if (!family) return [{ text: line }];
  const rules = family === "c" ? C_RULES : HASH_RULES;
  const state = { out: [] as Token[], inTag: false };
  let i = 0;
  while (i < line.length) {
    rules.lastIndex = i;
    const m = rules.exec(line);
    if (!m || m[0].length === 0) {
      plain(state.out, line.charAt(i));
      i++;
      continue;
    }
    i += m[0].length;
    take(state, m);
  }
  return state.out;
}

// Between a JSX tag's `<name` and its `>`, a name before `=` is an attribute, not an assignment.
function take(state: { out: Token[]; inTag: boolean }, m: RegExpExecArray): void {
  const [text, , , , open, tagName, attr, word] = m;
  if (open && tagName) {
    state.out.push(
      { text: open, role: "punct" },
      { text: tagName, role: /^[A-Z]/.test(tagName) ? "component" : "tag" },
    );
    state.inTag = true;
    return;
  }
  const name = attr || word;
  if (name) {
    if (attr && state.inTag) state.out.push({ text: name, role: "attr" });
    else if (KEYWORDS.has(name)) state.out.push({ text: name, role: "keyword" });
    else plain(state.out, name);
    return;
  }
  const role = literalRole(m);
  state.out.push({ text, role });
  if (role === "punct" && text.includes(">")) state.inTag = false;
}

function literalRole(m: RegExpExecArray): CodeRole {
  if (m[1]) return "comment";
  if (m[2]) return "string";
  if (m[3]) return "number";
  return "punct";
}

// Plain text (names, spaces, symbols no rule names) joins the plain token before it.
function plain(out: Token[], text: string): void {
  const last = out.at(-1);
  if (last && !last.role) last.text += text;
  else out.push({ text });
}
