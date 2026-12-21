# 0032. Code is coloured in a Web Worker with a token cache and hunk-first diffs

- **Status:** Accepted
- **Date:** 2026-12-18
- **Extended by:** [0041](0041-shiki-no-time-limit.md) (no per-line time limit)

## Context

[Decision 0024](0024-shiki-code-view.md) ran Shiki on the renderer's main thread using `@shikijs/engine-javascript`. A
V8 CPU profile of colouring a 2,614-line TypeScript diff showed **1,001.6 ms cold / 142.6 ms warm** spent synchronously
on the main thread, with **78.8%** of samples inside `@shikijs/engine-javascript`'s regex scanner, stalling scrolling
and input on large diffs and streaming code blocks.

We also benchmarked swapping to `@shikijs/engine-oniguruma` (WebAssembly). While cold load dropped (694 ms vs 1,002 ms),
warm tokenization on the same 2,614-line TypeScript file was **1.7× slower** (244.6 ms median vs 142.6 ms for V8-JIT'd
JS RegExps) because of per-line JS↔WASM string marshaling, while adding 156 kB to the lazy highlight bundle and requiring
`'wasm-unsafe-eval'` in CSP.

## Decision

- **Offload Shiki to a Web Worker.** Tokenization runs in a dedicated same-origin module Web Worker
  (`src/renderer/review/highlight.worker.ts`) so colouring a file never blocks the renderer's UI thread. Node tests
  and benchmarks run the same tokenizer core directly when `Worker` is absent.
- **Keep `@shikijs/engine-javascript` per decision 0024.** Keep the pure-JS engine inside the worker rather than
  switching to Oniguruma WASM, preserving faster warm tokenization, the original `highlightJsBytes` budget, and a strict
  CSP without `'wasm-unsafe-eval'`.
- **Cache, colour hunks first, and debounce streaming blocks.** `colourLines` keeps a bounded in-memory LRU cache of
  tokenized files and deduplicates in-flight requests; `useColours` colours visible hunks first when a whole file is not
  cached yet, and `useColouredText` debounces updates while a code block streams.

## Consequences

- `PAGE_CSP` in `src/shell.ts` adds only `worker-src 'self'`; `script-src 'self'` stays unchanged and no `.wasm` MIME
  type is needed.
- Pure file-extension and fence-language mapping moves to `highlight-lang.ts` so the main renderer bundle imports zero
  Shiki modules or grammars; all 27 grammars and the worker stay under `assets/highlight/` within the existing 1.6 MB
  `highlightJsBytes` budget.
- Main-thread diff highlighting drops from ~143 ms to under a few milliseconds for uncached files, and revisiting a
  cached file returns immediately without hitting the worker.
