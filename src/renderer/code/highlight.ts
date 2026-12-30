// Syntax colours from Shiki (decisions 0024, 0032): dispatches tokenization to a Web Worker with an in-memory LRU
// cache, hunk-first progressive highlighting for diffs, and debounced updates for streaming blocks.

import type { FileDiff, DiffLine as Line } from "@moonvane/core";
import { useEffect, useRef, useState } from "react";
import { enclosingAt } from "./enclosing.js";
import type { WorkerRequest, WorkerResponse } from "./highlight.worker.js";
import { grammarOfFence, languageOf, type Token } from "./highlight-lang.js";

export { grammarOfFence, languageOf, type Token };

const MAX_CACHE = 200;
const MAX_CACHE_CHARS = 500_000;
const STREAM_DEBOUNCE_MS = 80;

const cache = new Map<string, Token[][]>();
const inflight = new Map<string, Promise<Token[][]>>();

const keyOf = (code: string, lang: string) => `${lang}\0${code}`;

function getCached(code: string, lang: string): Token[][] | undefined {
  if (code.length > MAX_CACHE_CHARS) return undefined;
  const key = keyOf(code, lang);
  const hit = cache.get(key);
  if (!hit) return undefined;
  // Refresh LRU order on read.
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

function setCached(code: string, lang: string, lines: Token[][]): void {
  if (code.length > MAX_CACHE_CHARS) return;
  const key = keyOf(code, lang);
  if (cache.has(key)) cache.delete(key);
  else if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, lines);
}

type Pending = { resolve: (lines: Token[][]) => void; reject: (err: Error) => void };
let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL("./highlight.worker.ts", import.meta.url), { type: "module" });
  w.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
    const msg = event.data;
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if ("error" in msg) entry.reject(new Error(msg.error));
    else entry.resolve(msg.lines);
  });
  w.addEventListener("error", (event) => {
    const err = new Error(event.message || "Syntax highlighter worker failed");
    for (const entry of pending.values()) entry.reject(err);
    pending.clear();
    worker = null;
  });
  worker = w;
  return w;
}

function runInWorker(code: string, lang: string): Promise<Token[][]> {
  // Vite replaces import.meta.env.PROD with true in production builds, dropping the direct fallback from the main
  // bundle so Shiki and its grammars are emitted only once, inside highlight.worker.ts.
  if (typeof Worker === "undefined" && !import.meta.env?.PROD) {
    return import("./highlight-core.js").then(({ colourLinesDirect }) => colourLinesDirect(code, lang));
  }
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, code, lang } satisfies WorkerRequest);
  });
}

/** The text's lines as tokens with their roles, cached and run off the main thread in the renderer. */
export async function colourLines(code: string, lang: string): Promise<Token[][]> {
  const hit = getCached(code, lang);
  if (hit) return hit;
  const key = keyOf(code, lang);
  const running = inflight.get(key);
  if (running !== undefined) return running;
  const work = runInWorker(code, lang)
    .then((lines) => {
      setCached(code, lang, lines);
      return lines;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, work);
  return work;
}

/** The file as it was, from the file now and the diff's hunks applied backwards. */
export function oldFileOf(now: readonly string[], file: FileDiff): string[] {
  const old: string[] = [];
  let next = 1;
  const copyUpTo = (end: number) => {
    old.push(...now.slice(next - 1, Math.max(next - 1, end - 1)));
    next = Math.max(next, end);
  };
  for (const h of file.hunks) {
    copyUpTo(h.newLines === 0 ? h.newStart + 1 : h.newStart);
    old.push(...h.lines.filter((l) => l.kind !== "add").map((l) => l.text));
    next += h.lines.filter((l) => l.kind !== "del").length;
  }
  copyUpTo(now.length + 1);
  return old;
}

/** Both sides' text, and where each numbered line sits in it. Without the whole file, the hunks stand in for it. */
export function sidesOf(file: FileDiff, whole: readonly string[] | null) {
  if (whole) {
    const at = (lines: readonly string[]) => new Map(lines.map((_, i) => [i + 1, i]));
    const old = oldFileOf(whole, file);
    return { old, now: [...whole], oldAt: at(old), nowAt: at(whole) };
  }
  const sides = {
    old: [] as string[],
    now: [] as string[],
    oldAt: new Map<number, number>(),
    nowAt: new Map<number, number>(),
  };
  for (const l of file.hunks.flatMap((h) => h.lines)) {
    if (l.old !== undefined) sides.oldAt.set(l.old, sides.old.push(l.text) - 1);
    if (l.new !== undefined) sides.nowAt.set(l.new, sides.now.push(l.text) - 1);
  }
  return sides;
}

type Coloured = {
  old: Token[][];
  now: Token[][];
  oldAt: Map<number, number>;
  nowAt: Map<number, number>;
  /** `now` is the whole file now, its line n at n − 1, so the declarations around a line can be found in it. */
  whole: boolean;
};

/** A declaration around a line, as sticky scroll shows it: its line in the file now. */
export type EnclosingLine = { line: number; label: string; name: string };

/**
 * A diff's lines as tokens, coloured from the whole file once `whole` is read, from its hunks until then. A line is
 * plain while its grammar loads (`waiting`), and for a file with no grammar; `error` says why colouring failed.
 */
export function useColours(file: FileDiff | null, whole: readonly string[] | null) {
  const lang = file && !file.binary ? languageOf(file.path) : null;
  const [coloured, setColoured] = useState<Coloured | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!lang || !file) {
      setColoured(null);
      setError(null);
      return;
    }
    let live = true;
    let wholeDone = false;
    setError(null);
    const sides = sidesOf(file, whole);
    // An added file's one hunk is the whole file.
    const isWhole = whole !== null || file.status === "added";
    const oldText = sides.old.join("\n");
    const nowText = sides.now.join("\n");
    const cachedOld = getCached(oldText, lang);
    const cachedNow = getCached(nowText, lang);
    if (cachedOld && cachedNow) {
      setColoured({ old: cachedOld, now: cachedNow, oldAt: sides.oldAt, nowAt: sides.nowAt, whole: isWhole });
      return;
    }
    if (whole) {
      // Colour the hunks first so visible lines paint immediately while the worker colours the whole file.
      const hunks = sidesOf(file, null);
      Promise.all([colourLines(hunks.old.join("\n"), lang), colourLines(hunks.now.join("\n"), lang)]).then(
        ([old, now]) => {
          if (live && !wholeDone) setColoured({ old, now, oldAt: hunks.oldAt, nowAt: hunks.nowAt, whole: false });
        },
        () => undefined,
      );
    }
    Promise.all([colourLines(oldText, lang), colourLines(nowText, lang)]).then(
      ([old, now]) => {
        wholeDone = true;
        if (live) setColoured({ old, now, oldAt: sides.oldAt, nowAt: sides.nowAt, whole: isWhole });
      },
      (err: unknown) =>
        live && setError(`Couldn't colour ${file.path}: ${err instanceof Error ? err.message : String(err)}`),
    );
    return () => {
      live = false;
    };
  }, [file, whole, lang]);
  const tokensOf = (l: Line): readonly Token[] => {
    const row =
      coloured &&
      (l.kind === "del"
        ? coloured.old[coloured.oldAt.get(l.old ?? 0) ?? -1]
        : coloured.now[coloured.nowAt.get(l.new ?? 0) ?? -1]);
    // A line whose text differs from its row (a hunk that no longer matches the file read) stays plain.
    return row && row.map((t) => t.text).join("") === l.text ? row : [{ text: l.text }];
  };
  // Only from the whole file: the hunks alone leave out the declarations above them.
  const enclosingOf = (line: number): EnclosingLine[] => {
    const at = coloured?.whole ? coloured.nowAt.get(line) : undefined;
    if (!coloured || at === undefined) return [];
    return enclosingAt(coloured.now, at).map((s) => ({ line: s.at + 1, label: s.label, name: s.name }));
  };
  return { tokensOf, enclosingOf, error, waiting: (lang !== null && coloured === null && error === null) || undefined };
}

const plainLines = (text: string): Token[][] => text.split("\n").map((l) => (l ? [{ text: l }] : []));

/** A block of code's lines as tokens: plain until its grammar loads, and for no grammar; `error` says why it failed. */
export function useColouredText(text: string, grammar: string | null) {
  const [coloured, setColoured] = useState<{ text: string; lines: Token[][] } | null>(() => {
    const hit = grammar ? getCached(text, grammar) : undefined;
    return hit ? { text, lines: hit } : null;
  });
  const [error, setError] = useState<string | null>(null);
  const hasPainted = useRef(coloured !== null);
  useEffect(() => {
    if (!grammar) {
      setError(null);
      return;
    }
    const hit = getCached(text, grammar);
    if (hit) {
      hasPainted.current = true;
      setError(null);
      setColoured({ text, lines: hit });
      return;
    }
    let live = true;
    setError(null);
    const run = () => {
      colourLines(text, grammar).then(
        (lines) => {
          if (!live) return;
          hasPainted.current = true;
          setColoured({ text, lines });
        },
        (err: unknown) =>
          live && setError(`Couldn't colour this code: ${err instanceof Error ? err.message : String(err)}`),
      );
    };
    if (!hasPainted.current) {
      run();
      return () => {
        live = false;
      };
    }
    const timer = setTimeout(run, STREAM_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, grammar]);
  const cached = grammar ? getCached(text, grammar) : undefined;
  return { lines: coloured?.text === text ? coloured.lines : (cached ?? plainLines(text)), error };
}
