import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { expect, it } from "vitest";
import { type Timed, table } from "../../scripts/task-run.ts";

const run = (start: number, show: number): Timed[] => [
  { task: "Start a session", actions: 2, writes: true, ms: start },
  { task: "Show another session", actions: 1, writes: false, ms: show },
];

it("has each task's presses and clicks, and the middle, fastest and slowest of its times", () => {
  const rows = table([run(480, 40), run(430, 95), run(455, 35)]).split("\n");
  expect(rows.map((row) => row.trim().split(/ {2,}/))).toEqual([
    ["Presses and clicks", "Middle", "Fastest", "Slowest"],
    ["Start a session", "2 and what you write", "455 ms", "430 ms", "480 ms"],
    ["Show another session", "1", "40 ms", "35 ms", "95 ms"],
  ]);
});

/** What the stand-in says after each message it is given, as Claude Code would in stream-json. */
async function said(messages: string[], cwd?: string): Promise<{ type: string; total_cost_usd?: number }[]> {
  const home = mkdtempSync(join(tmpdir(), "task-run-"));
  const standIn = resolve("scripts/task-run-claude.mjs");
  const claude = spawn(process.execPath, [standIn, "--output-format", "stream-json"], {
    ...{ cwd, env: { ...process.env, HOME: home } },
  });
  for (const content of messages) claude.stdin.write(`${JSON.stringify({ type: "user", message: { content } })}\n`);
  claude.stdin.end();
  const lines: string[] = [];
  for await (const line of createInterface({ input: claude.stdout })) lines.push(line);
  rmSync(home, { recursive: true });
  return lines.map((line) => JSON.parse(line));
}

// MoonVane reads a session's name when a turn has cost something. A stand-in that costs nothing left the row with
// its folder's name whenever the app read the conversation before the stand-in had written it.
it("has every turn of the stand-in cost something, as Claude Code's do", async () => {
  const results = (await said(["First task", "Again"])).filter((message) => message.type === "result");
  expect(results.map((result) => result.total_cost_usd)).toEqual([0.001, 0.002]);
});

it("has the stand-in change a little in each of many files, as a change of ordinary size does", async () => {
  const project = mkdtempSync(join(tmpdir(), "task-run-project-"));
  mkdirSync(join(project, "src", "many"), { recursive: true });
  const lines = Array.from({ length: 120 }, (_, at) => `export const line${at} = ${at};`).join("\n");
  for (const name of ["a.ts", "b.ts"]) writeFileSync(join(project, "src", "many", name), lines);
  await said(["Edit many files"], project);
  for (const name of ["a.ts", "b.ts"]) {
    const changed = readFileSync(join(project, "src", "many", name), "utf8").split("\n");
    expect(changed.filter((line) => line.endsWith("+ 1;"))).toEqual([
      "export const line0 = 0 + 1;",
      "export const line50 = 50 + 1;",
      "export const line100 = 100 + 1;",
    ]);
  }
  rmSync(project, { recursive: true });
});
