// Runs Shiki tokenization off the renderer main thread (decision 0032).

import { colourLinesDirect } from "./highlight-core.js";
import type { Token } from "./highlight-lang.js";

export type WorkerRequest = { id: number; code: string; lang: string };
export type WorkerResponse = { id: number; lines: Token[][] } | { id: number; error: string };

self.addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const { id, code, lang } = event.data;
  colourLinesDirect(code, lang).then(
    (lines) => self.postMessage({ id, lines } satisfies WorkerResponse),
    (err: unknown) =>
      self.postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies WorkerResponse),
  );
});
