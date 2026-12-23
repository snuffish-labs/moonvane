# 0024. Code is coloured by Shiki and shown in one code view

- **Status:** Accepted; the eight roles are thirteen since [0073](0073-thirteen-code-roles.md)
- **Date:** 2026-12-17

## Context

[Decision 0010](0010-own-syntax-colours.md) coloured diff lines with one regular expression per language family,
read a line at a time. The audit in PR #519 found what that costs: C#, Razor, SQL, PowerShell and HTML show
uncoloured, though the pull requests Klådler reviews are mostly in them; a block comment or string colours only its
first line, and a word like `try` inside a comment turns purple as a keyword; code blocks in the chat and in comments,
and the Threads tab's lines, have no colours at all, and each place draws code its own way. Snuffish picked frames A,
D and E from the code-presentation canvas on 2026-12-17 ([tracking issue #521](https://github.com/snuffish/kladler/issues/521)).
0010 said a library would come in with a new record once colours mattered more; they do.

## Decision

- **Shiki colours all code**, from its parts only: `@shikijs/core`, `@shikijs/engine-javascript` (the grammars'
  regular expressions run as JavaScript, so no WebAssembly) and one `@shikijs/langs` grammar per language, each loaded
  the first time a file in it is shown. Not the `shiki` package, which bundles the WebAssembly engine and every theme.
- **No theme package.** Our theme maps Shiki's scopes onto DESIGN.md's eight `--code-*` roles as CSS variables, so
  Mocha and Latte switch by themselves and `tests/contrast.test.ts` keeps checking the colours.
- **Tokens, never HTML.** Klådler asks Shiki for tokens (`codeToTokens`) and draws them as React elements; nothing
  from it goes in through `innerHTML`.
- **Whole files.** A diff colours the old and the new file whole, then cuts them into rows, so a comment or string
  that spans lines keeps its colour.
- **One code view** (frame A on the canvas) draws every code block, snippet and file: a thin header with the file
  name or language, the line count, Copy, Wrap and Open; numbered lines for a file; sideways scroll inside the block.
- Languages come from the file name, then a fence's language, then a `#!` line; anything else stays plain rather than
  guessed.

## Consequences

- One runtime dependency (the three Shiki packages, about 110 KB unpacked before grammars). Shiki and each grammar
  are chunks of their own in `dist/renderer/assets/highlight`, loaded the first time code is coloured, so the window's
  start doesn't load them. They have their own budget in `perf-budgets.json` (`highlightJsBytes`, about 1.5 MB for
  the first set), apart from the window's total JS.
- A grammar loads the first time its language shows: until then the code shows plain, then the colours swap in, with
  no animation.
- Languages are added one import at a time; the first set is TypeScript/TSX, JavaScript, JSON, CSS/SCSS, HTML, Razor,
  C#, SQL, PowerShell, Bash, Python, YAML, XML, Markdown, Dockerfile and Bicep, plus Rust, Go, Java, Kotlin, Swift,
  C and TOML, which the old colouring covered. `.jsx` uses the TSX grammar and C++ the C grammar, rather than
  grammars of their own (C++'s is about 800 KB). Ruby, which the old colouring also covered, shows plain: its grammar
  embeds a dozen others and comes to about 1 MB.
- `src/renderer/review/syntax.ts` goes in CV1. This record replaces 0010.
