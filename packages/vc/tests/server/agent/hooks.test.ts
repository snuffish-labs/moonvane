import { mkdirSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  compactHold,
  EDIT_TOOLS,
  editTarget,
  GATED_TOOLS,
  hasPluginCommands,
  hooksFor,
  insideProject,
} from "../../../src/server/agent/hooks.js";
import { ContractStore } from "../../../src/server/decisions/contract.js";
import { SessionFiles } from "../../../src/server/session/session-files.js";
import { tempDir } from "../helpers.js";

describe("server/agent/hooks.ts hooks", () => {
  const fixture = JSON.parse(readFileSync(new URL("../../fixtures/p8-stop-hook.json", import.meta.url), "utf8")) as {
    stops: Record<string, unknown>[];
  };

  it("no hooks unless vc asks for them", () => {
    expect(hooksFor({})).toBeUndefined();
  });

  it("Stop hook over the P8 stops: blocks once with a reason, then lets the turn end", async () => {
    const store = new ContractStore(new SessionFiles(tempDir(), "s1"));
    store.save({
      screen: "layout.html",
      version: 1,
      state: "agreed",
      reminded: false,
      file: "contract-layout-1.html",
      rows: [],
      updatedAt: 0,
    });
    const hooks = hooksFor({ onStop: (input) => store.stopCheck(input, true) });
    const stop = hooks!.Stop![0]!.hooks[0]!;
    const out = [];
    for (const input of fixture.stops)
      out.push(await stop(input as never, undefined, { signal: new AbortController().signal }));
    expect(out[0]).toMatchObject({ decision: "block", reason: expect.stringContaining("Compare") });
    expect(out[1]).toEqual({});
    expect(out[2]).toEqual({});
  });

  it("an edit tool's PostToolUse hook reports the edit", async () => {
    const edits: unknown[] = [];
    const hooks = hooksFor({ onEdit: (i) => void edits.push(i) });
    const post = hooks!.PostToolUse![0]!;
    expect(post.matcher).toBe(EDIT_TOOLS);
    const input = { hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: "a.ts" } };
    expect(await post.hooks[0]!(input as never, "t", { signal: new AbortController().signal })).toEqual({});
    expect(edits).toEqual([{ toolName: "Edit", toolInput: { file_path: "a.ts" } }]);
  });

  it("an edit tool's PreToolUse hook passes the tool and input on, and returns the app's answer", async () => {
    const deny = {
      hookSpecificOutput: {
        hookEventName: "PreToolUse" as const,
        permissionDecision: "deny" as const,
        permissionDecisionReason: "show it first",
      },
    };
    const seen: unknown[] = [];
    const hooks = hooksFor({ beforeEdit: (i) => (seen.push(i), i.toolName === "Write" ? deny : {}) });
    const pre = hooks!.PreToolUse![0]!;
    expect(pre.matcher).toBe(GATED_TOOLS);
    expect(new RegExp(`^(${pre.matcher})$`).test("Bash")).toBe(true);
    const run = (tool: string) =>
      pre.hooks[0]!(
        { hook_event_name: "PreToolUse", tool_name: tool, tool_input: { file_path: "a.ts" } } as never,
        "t",
        { signal: new AbortController().signal },
      );
    expect(await run("Write")).toEqual(deny);
    expect(await run("Edit")).toEqual({});
    expect(seen).toEqual([
      { toolName: "Write", toolInput: { file_path: "a.ts" } },
      { toolName: "Edit", toolInput: { file_path: "a.ts" } },
    ]);
    expect(hooks!.PostToolUse).toBeUndefined();
  });
});

describe("server/agent/hooks.ts bundled plugin", () => {
  it("hasPluginCommands looks for a vc: command", () => {
    expect(hasPluginCommands([{ name: "compact" }, { name: "vc:redesign" }])).toBe(true);
    expect(hasPluginCommands([{ name: "compact" }, { name: "vcx" }])).toBe(false);
    expect(hasPluginCommands([])).toBe(false);
  });
});

describe("server/agent/hooks.ts edit paths", () => {
  it("editTarget reads file_path, or notebook_path for NotebookEdit", () => {
    expect(editTarget("Edit", { file_path: "/p/a.ts" })).toBe("/p/a.ts");
    expect(editTarget("MultiEdit", { file_path: "b.ts", edits: [] })).toBe("b.ts");
    expect(editTarget("Write", { file_path: "c.ts", content: "" })).toBe("c.ts");
    expect(editTarget("NotebookEdit", { notebook_path: "/p/n.ipynb" })).toBe("/p/n.ipynb");
    expect(editTarget("NotebookEdit", { file_path: "/p/n.ipynb" })).toBeNull();
    expect(editTarget("Edit", {})).toBeNull();
    expect(editTarget("Edit", null)).toBeNull();
  });

  it("insideProject: inside, outside, relative, .. escapes and sibling prefixes", () => {
    const root = realpathSync(tempDir());
    const proj = join(root, "proj");
    mkdirSync(join(proj, "src"), { recursive: true });
    mkdirSync(join(root, "proj-other"));
    expect(insideProject(join(proj, "src", "a.ts"), proj)).toBe(true);
    expect(insideProject(join(proj, "new", "deep", "b.ts"), proj)).toBe(true);
    expect(insideProject("src/a.ts", proj)).toBe(true);
    expect(insideProject("../outside.ts", proj)).toBe(false);
    expect(insideProject(join(proj, "src", "..", "..", "x.ts"), proj)).toBe(false);
    expect(insideProject(join(root, "proj-other", "a.ts"), proj)).toBe(false);
    expect(insideProject("/etc/hosts", proj)).toBe(false);
  });

  it("insideProject resolves symlinks on both sides and exempts the artifact root under cwd", () => {
    const root = realpathSync(tempDir());
    const real = join(root, "real");
    mkdirSync(join(real, ".cache", "artifacts"), { recursive: true });
    const link = join(root, "link");
    symlinkSync(real, link);
    expect(insideProject(join(real, "a.ts"), link)).toBe(true);
    expect(insideProject(join(link, "a.ts"), real)).toBe(true);
    const artifacts = join(link, ".cache", "artifacts");
    expect(insideProject(join(real, ".cache", "artifacts", "x", "screen.html"), link, [artifacts])).toBe(false);
    expect(insideProject(join(real, ".cache", "other.ts"), link, [artifacts])).toBe(true);
  });
});

describe("server/agent/hooks.ts holding a plan session's automatic compact (HO4d)", () => {
  it("holds the first automatic compact in a plan session and asks, then lets the next through and closes it", () => {
    let asked = 0;
    const signals: AbortSignal[] = [];
    const hold = compactHold(async (signal) => {
      asked++;
      signals.push(signal);
      return true;
    });
    // A session without a plan is never held.
    expect(hold.before("auto")).toEqual({});
    hold.plan();
    // A manual /compact is never held.
    expect(hold.before("manual")).toEqual({});
    expect(hold.before("auto")).toMatchObject({ decision: "block" });
    expect(asked).toBe(1);
    expect(hold.before("auto")).toEqual({});
    expect(asked).toBe(1);
    // The compact that went through makes the question moot: its card closes.
    expect(signals[0]?.aborted).toBe(true);
  });

  it("closes the question when Claude Code compacts despite the hold, as it does when the conversation can't fit", () => {
    const signals: AbortSignal[] = [];
    const hold = compactHold(async (signal) => {
      signals.push(signal);
      return true;
    });
    hold.plan();
    expect(hold.before("auto")).toMatchObject({ decision: "block" });
    expect(signals[0]?.aborted).toBe(false);
    hold.after();
    expect(signals[0]?.aborted).toBe(true);
    // Held once already: the next automatic compact goes through.
    expect(hold.before("auto")).toEqual({});
  });

  it("answers PostCompact through the hook it is given", async () => {
    let compacted = 0;
    const hooks = hooksFor({ afterCompact: () => compacted++ });
    const run = hooks?.PostCompact?.[0]?.hooks[0];
    const input = {
      hook_event_name: "PostCompact",
      trigger: "auto",
      compact_summary: "",
      session_id: "s",
      transcript_path: "t",
      cwd: "/",
    } as const;
    expect(await run?.(input as never, undefined, { signal: new AbortController().signal })).toEqual({});
    expect(compacted).toBe(1);
    // A subagent's own compact leaves the session's question open.
    await run?.({ ...input, agent_id: "a1" } as never, undefined, { signal: new AbortController().signal });
    expect(compacted).toBe(1);
  });

  it("holds once per Claude Code session: a new one in the window gets its own", () => {
    let asked = 0;
    const hold = compactHold(async () => {
      asked++;
      return true;
    });
    hold.plan();
    expect(hold.before("auto")).toMatchObject({ decision: "block" });
    hold.reset();
    expect(hold.before("auto")).toMatchObject({ decision: "block" });
    expect(asked).toBe(2);
  });

  it("answers PreCompact through the hook it is given", async () => {
    const hooks = hooksFor({ beforeCompact: (trigger) => (trigger === "auto" ? { decision: "block" } : {}) });
    const run = hooks?.PreCompact?.[0]?.hooks[0];
    const input = {
      hook_event_name: "PreCompact",
      trigger: "auto",
      custom_instructions: null,
      session_id: "s",
      transcript_path: "t",
      cwd: "/",
    } as const;
    expect(await run?.(input as never, undefined, { signal: new AbortController().signal })).toEqual({
      decision: "block",
    });
    // A subagent's own compact is never held.
    expect(
      await run?.({ ...input, agent_id: "a1" } as never, undefined, { signal: new AbortController().signal }),
    ).toEqual({});
  });
});
