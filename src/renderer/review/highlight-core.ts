// Shiki tokenizer core (decision 0029): runs inside the highlight Web Worker in the renderer, or directly in Node
// tests/benchmarks. Maps Shiki scopes onto DESIGN.md's `--code-*` roles without HTML injection.

import type { HighlighterCore, LanguageRegistration, ThemeRegistration } from "@shikijs/core";
import type { CodeRole } from "../../ui/components/Diff.js";
import type { Token } from "./highlight-lang.js";

type Grammar = () => Promise<{ default: LanguageRegistration[] }>;

const GRAMMARS: Record<string, Grammar> = {
  typescript: () => import("@shikijs/langs/typescript"),
  tsx: () => import("@shikijs/langs/tsx"),
  javascript: () => import("@shikijs/langs/javascript"),
  json: () => import("@shikijs/langs/json"),
  css: () => import("@shikijs/langs/css"),
  scss: () => import("@shikijs/langs/scss"),
  html: () => import("@shikijs/langs/html"),
  razor: () => import("@shikijs/langs/razor"),
  csharp: () => import("@shikijs/langs/csharp"),
  sql: () => import("@shikijs/langs/sql"),
  powershell: () => import("@shikijs/langs/powershell"),
  bash: () => import("@shikijs/langs/bash"),
  python: () => import("@shikijs/langs/python"),
  yaml: () => import("@shikijs/langs/yaml"),
  xml: () => import("@shikijs/langs/xml"),
  markdown: () => import("@shikijs/langs/markdown"),
  docker: () => import("@shikijs/langs/docker"),
  bicep: () => import("@shikijs/langs/bicep"),
  rust: () => import("@shikijs/langs/rust"),
  go: () => import("@shikijs/langs/go"),
  java: () => import("@shikijs/langs/java"),
  kotlin: () => import("@shikijs/langs/kotlin"),
  swift: () => import("@shikijs/langs/swift"),
  c: () => import("@shikijs/langs/c"),
  toml: () => import("@shikijs/langs/toml"),
};

// Later rules win over earlier ones for the same token, so the narrow scopes come last.
const ROLES: [CodeRole, string[]][] = [
  ["punct", ["punctuation", "meta.brace", "keyword.operator"]],
  ["keyword", ["keyword", "storage", "keyword.control", "markup.heading", "entity.name.section"]],
  ["keyword", ["keyword.operator.new", "keyword.operator.expression", "keyword.operator.logical.python"]],
  ["component", ["entity.name.type", "entity.name.class", "entity.name.namespace", "support.type", "support.class"]],
  ["tag", ["entity.name.function", "support.function", "entity.name.tag", "markup.underline.link"]],
  ["attr", ["entity.other.attribute-name", "support.type.property-name", "variable.other.property.yaml"]],
  ["number", ["constant.numeric", "constant.language", "constant.character", "support.constant"]],
  ["string", ["string", "markup.inline.raw", "markup.fenced_code"]],
  ["comment", ["comment", "punctuation.definition.comment"]],
];

const PLAIN = "var(--fg)";
const THEME: ThemeRegistration = {
  name: "kladler",
  type: "dark",
  fg: PLAIN,
  bg: "transparent",
  settings: ROLES.map(([role, scope]) => ({ scope, settings: { foreground: `var(--code-${role})` } })),
};
const ROLE_OF = new Map<string, CodeRole>(ROLES.map(([role]) => [`var(--code-${role})`, role]));

let highlighter: Promise<HighlighterCore> | null = null;
const loading = new Map<string, Promise<void>>();

async function grammarFor(lang: string): Promise<HighlighterCore> {
  // jsdom's Blob lacks .stream(), which @shikijs/engine-oniguruma/wasm-inlined uses to gunzip its WASM bytes.
  if (typeof Blob !== "undefined" && typeof Blob.prototype.stream !== "function") {
    Blob.prototype.stream = function (this: Blob) {
      return new ReadableStream({
        start: async (controller) => {
          controller.enqueue(new Uint8Array(await this.arrayBuffer()));
          controller.close();
        },
      });
    };
  }
  // Shiki and Oniguruma WASM load only on the first highlight request (inside the worker when in a browser).
  highlighter ??= Promise.all([
    import("@shikijs/core"),
    import("@shikijs/engine-oniguruma"),
    import("@shikijs/engine-oniguruma/wasm-inlined"),
  ]).then(([core, engine, wasm]) =>
    core.createHighlighterCore({
      themes: [THEME],
      langs: [],
      engine: engine.createOnigurumaEngine(wasm),
    }),
  );
  const shiki = await highlighter;
  const grammar = GRAMMARS[lang];
  if (!grammar) throw new Error(`No grammar for ${lang}`);
  if (!loading.has(lang))
    loading.set(
      lang,
      grammar().then((m) => shiki.loadLanguage(...m.default)),
    );
  await loading.get(lang);
  return shiki;
}

/** The text's lines as tokens with their roles; a token joins the one before it when their roles match. */
export async function colourLinesDirect(code: string, lang: string): Promise<Token[][]> {
  const shiki = await grammarFor(lang);
  return shiki.codeToTokensBase(code, { lang, theme: THEME.name ?? "" }).map((line) => {
    const out: Token[] = [];
    for (const t of line) {
      const role = t.color ? ROLE_OF.get(t.color) : undefined;
      const last = out.at(-1);
      if (last && last.role === role) last.text += t.content;
      else out.push(role ? { text: t.content, role } : { text: t.content });
    }
    return out;
  });
}
