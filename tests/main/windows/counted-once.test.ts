import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import type { OpenSession, Sessions } from "../../../src/main/sessions/sessions.js";
import { WorkspaceStore } from "../../../src/main/windows/workspace-store.js";

// Before the imports above run: core reads the home folder as it loads.
const before = vi.hoisted(() => {
  const { HOME } = process.env;
  process.env.HOME = `${process.env.TMPDIR ?? "/tmp"}/moonvane-counted-${process.pid}`;
  return { HOME };
});
const projects = join(process.env.HOME ?? "", ".claude/projects/-work-a");
const dir = mkdtempSync(join(tmpdir(), "moonvane-counted-"));

afterAll(() => {
  rmSync(process.env.HOME ?? "", { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
  if (before.HOME === undefined) delete process.env.HOME;
  else process.env.HOME = before.HOME;
});

const TWICE = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
const LESS = "1b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
const NEVER_ENDED = "2b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
const GONE = "3b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";

/** What a launch brings back of a file with these sessions, and what it logged. */
async function restored(file: object) {
  mkdirSync(projects, { recursive: true });
  const cost = (cacheReadInputTokens: number) =>
    `${JSON.stringify({ type: "cost-state", totalCostUSD: 1, modelUsage: { sonnet: { inputTokens: 100, cacheReadInputTokens } } })}\n`;
  writeFileSync(join(projects, `${TWICE}.jsonl`), `{"type":"user"}\n${cost(100)}${cost(400)}`);
  writeFileSync(join(projects, `${LESS}.jsonl`), cost(8900));
  writeFileSync(join(projects, `${NEVER_ENDED}.jsonl`), '{"type":"user"}\n');
  const path = join(dir, "open-sessions.json");
  writeFileSync(path, JSON.stringify(file));
  const logged: string[] = [];
  const store = new WorkspaceStore({
    file: path,
    onChange: () => undefined,
    onGroups: () => undefined,
    onSaveError: (err) => {
      throw err;
    },
    onError: (what) => `${logged.push(what)}`,
    phasesBefore: () => [],
  });
  let back: OpenSession[] = [];
  const sessions = {
    bringBack: (saved: OpenSession[]) => {
      back = saved;
      return [];
    },
  } as unknown as Sessions;
  await store.restore(sessions, { dir: null, baseDir: dir });
  return { tokens: back.map((s) => s.tokens), logged };
}

const saved = [TWICE, LESS, NEVER_ENDED, GONE].map((resume) => ({ cwd: "/work/a", resume, mode: null, tokens: 900 }));

it("takes the tokens that restarts counted again out of a file from before each counted once", async () => {
  expect(await restored({ sessions: saved })).toEqual({
    tokens: [500, 900, 900, 900],
    logged: ["Counting the tokens of the session in /work/a again"],
  });
});

it("leaves the tokens of a file it wrote since as they are", async () => {
  expect(await restored({ sessions: saved, countedOnce: true })).toEqual({ tokens: [900, 900, 900, 900], logged: [] });
});
