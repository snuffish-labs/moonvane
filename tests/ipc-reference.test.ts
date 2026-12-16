import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const channels = (text: string, pattern: RegExp) => new Set([...text.matchAll(pattern)].map(([, name]) => name));

// docs/reference/ipc.md is the list a reader trusts, so it must name exactly the channels the preload uses.
it("lists every IPC channel the preload uses, and no other", () => {
  const preload = channels(
    readFileSync(resolve(root, "src/preload.cts"), "utf8"),
    /\.(?:invoke|send|on)\(\s*"([a-z-]+:[a-z-]+)"/g,
  );
  const page = channels(readFileSync(resolve(root, "docs/reference/ipc.md"), "utf8"), /^\| `([a-z-]+:[a-z-]+)` \|/gm);
  expect([...page].sort()).toEqual([...preload].sort());
});
