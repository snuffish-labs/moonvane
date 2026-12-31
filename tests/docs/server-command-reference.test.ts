import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { REMOTE_WORDS } from "../../src/server/remote-control.js";

it("lists the words of the server's command as the command does", () => {
  const page = readFileSync(resolve(import.meta.dirname, "../../docs/reference/server-command.md"), "utf8");
  expect([...page.matchAll(/^\| `(.+)` \| (.+) \|$/gm)].map(([, typed, does]) => [typed, does])).toEqual(REMOTE_WORDS);
});
