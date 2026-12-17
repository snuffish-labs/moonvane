# 0010. Syntax colours in the review without a highlighter library

- **Status:** Replaced by [0024](0024-shiki-code-view.md)
- **Date:** 2026-12-16

## Context

Plan step 6b3 colours the Review tab's diff lines with DESIGN.md's eight `--code-*` roles (keyword, tag, component,
attr, string, number, punct, comment). Libraries that do this (Shiki, highlight.js, Prism) know hundreds of
languages and grammars well, but are large (Shiki ships TextMate grammars and a WebAssembly regex engine; highlight.js
is about 1 MB unpacked with all languages), each has its own theme names to map onto our roles, and AGENTS.md asks
for a reason before any new runtime dependency. A diff also shows lines out of context, so a full grammar's
multi-line state is mostly lost anyway.

## Decision

- `src/renderer/review/syntax.ts` reads each line on its own with one regular expression per family: C-like
  (TypeScript, JavaScript, JSX, JSON, CSS, Rust, Go, Java, Kotlin, Swift, C, C#) and `#`-comment (Python, shell,
  Ruby, YAML, TOML). It finds comments, strings, numbers, JSX tags and components, JSX attributes, a shared keyword
  list and punctuation. Other files (Markdown, text) stay plain.
- About 100 lines, tested in `tests/review-syntax.test.ts`.

## Consequences

- A block comment or template string that spans lines is coloured only where it starts; a keyword from another
  language can be coloured as one. Both are cosmetic.
- If the colours turn out to matter more (the chat's code blocks, a split view, many languages), a library comes in
  with a new record that replaces this one.
