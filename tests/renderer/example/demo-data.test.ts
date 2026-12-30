import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

// `npm run demo` runs under Node itself, which reads no `.js` import as the `.ts` file beside it.
const FLAGS = ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e"];
const DATA = new URL("../../../src/renderer/example/demo-data.ts", import.meta.url).href;

it("loads in Node as the demo's script loads it, and gives every session the link its Review needs", async () => {
  const print = `const { start, started } = await import(${JSON.stringify(DATA)});
    console.log(JSON.stringify([...start.sessions, started].map((s) => s.link)));`;
  const { stdout } = await promisify(execFile)(process.execPath, [...FLAGS, print]);
  expect(JSON.parse(stdout)).toEqual(["link-1", "link-2", "link-3", "link-4"]);
});
