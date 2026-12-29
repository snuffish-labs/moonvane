import { spawn } from "node:child_process";
import { once } from "node:events";
import { expect, it } from "vitest";
import { followClaudeCode } from "../../src/runtime/claude-process.js";
import { runInSessionContext } from "../../src/runtime/lifecycle.js";

/** Stands in for Claude Code: any program will do, by the path it is started with. */
const CLAUDE = process.execPath;
const start = async (file = CLAUDE, args = ["-e", ""]) => {
  const child = spawn(file, args);
  await once(child, "exit");
  return child.pid;
};

it("tells each Claude Code its own session starts, and no other process", async () => {
  const told: { a: number[]; b: number[] } = { a: [], b: [] };
  const session = (name: "a" | "b") => {
    const context = { stderr: () => undefined };
    const end = runInSessionContext(context, () => followClaudeCode(CLAUDE, (pid) => told[name].push(pid)));
    return { end, start: (...args: Parameters<typeof start>) => runInSessionContext(context, () => start(...args)) };
  };
  const [a, b] = [session("a"), session("b")];
  const [first, second] = [await a.start(), await b.start()];
  await a.start("/bin/sh", ["-c", ""]);
  // Started through a script's interpreter, as the SDK does with one that isn't a program of its own.
  const third = await a.start("/bin/sh", ["-c", "", CLAUDE]);
  a.end();
  await a.start();
  b.end();
  expect(told).toEqual({ a: [first, third], b: [second] });
});

it("tells one that the window had started anew, which runs in the context the pool made for the session", async () => {
  const told: number[] = [];
  const [outer, other] = [{ stderr: () => undefined }, { stderr: () => undefined }];
  const end = runInSessionContext({ stderr: () => undefined, outer }, () =>
    followClaudeCode(CLAUDE, (pid) => told.push(pid)),
  );
  const rewound = await runInSessionContext(outer, () => start());
  await runInSessionContext(other, () => start());
  await start();
  end();
  expect(told).toEqual([rewound]);
});
