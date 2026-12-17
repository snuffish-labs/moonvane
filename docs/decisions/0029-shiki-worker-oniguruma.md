# 0029. Code is coloured in a Web Worker with Shiki's Oniguruma WASM engine

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

[Decision 0024](0024-shiki-code-view.md) ran Shiki on the renderer's main thread using `@shikijs/engine-javascript` so
no WebAssembly was needed. A V8 CPU profile of colouring a 2,614-line TypeScript diff showed **1,001.6 ms cold /
142.6 ms warm** spent synchronously on the main thread, with **78.8%** of samples inside
`@shikijs/engine-javascript`'s regex scanner, stalling scrolling and input on large diffs and streaming code blocks.

## Decision

- **Offload Shiki to a Web Worker.** Tokenization runs in a dedicated same-origin module Web Worker
  (`src/renderer/review/highlight.worker.ts`) so colouring a file never blocks the renderer's UI thread. Node tests
  and benchmarks run the same tokenizer core directly when `Worker` is absent.
- **Oniguruma WebAssembly replaces the JavaScript regex engine.** `@shikijs/engine-oniguruma` (`wasm-inlined`)
  replaces `@shikijs/engine-javascript` inside the lazy highlight worker bundle, superseding decision 0024's JS-engine
  choice.
- **Cache, colour hunks first, and debounce streaming blocks.** `colourLines` keeps a bounded in-memory LRU cache of
  tokenized files and deduplicates in-flight requests; `useColours` colours visible hunks first when a whole file is
  not cached yet, and `useColouredText` debounces updates while a code block streams.

## Consequences

- `PAGE_CSP` in `src/shell.ts` adds `'wasm-unsafe-eval'` to `script-src` and `worker-src 'self'`, and `PAGE_TYPES`
  adds `".wasm": "application/wasm"`, keeping every external origin and `unsafe-eval` blocked.
- Because the 212 kB gzipped WASM engine sits inside the lazy `assets/highlight/` folder instead of the 68 kB JS
  regex engine, `perf-budgets.json`'s `highlightJsBytes` rises from `1600000` to `1750000`. Eager `totalJsBytes` and
  `largestChunkBytes` add zero bytes, and the pure language-mapping module stays out of the worker's bundle so grammars
  are emitted once.
- Main-thread diff highlighting drops from ~143 ms to under a few milliseconds, and revisiting a file hits the LRU
  cache immediately.
