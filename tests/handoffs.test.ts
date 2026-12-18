import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  afterPhase,
  answerOf,
  editHandoff,
  Handoffs,
  handoffChecks,
  handoffReplyOf,
  midPhase,
  saveHandoff,
} from "../src/handoffs.js";
import { openLog } from "../src/log.js";
import type { SessionInfo } from "../src/sessions.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  }).trim();

function repo(): string {
  // git reports the real path, and macOS keeps tmpdir() behind the /var -> /private/var link.
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "kladler-handoff-")));
  git(cwd, "init", "-q", "-b", "checkout/payments");
  writeFileSync(join(cwd, "a.txt"), "a\n");
  git(cwd, "add", "--all");
  git(cwd, "commit", "-q", "-m", "start");
  return cwd;
}

const usage = (n: number) => ({ input_tokens: n, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 });
/** Claude Code's transcript: the session's answers, and a subagent's after them. */
const transcript = [
  { type: "user", message: { content: "Go" } },
  { type: "assistant", message: { usage: { ...usage(1000), cache_read_input_tokens: 600_000, output_tokens: 500 } } },
  { type: "assistant", isSidechain: true, message: { usage: usage(9) } },
]
  .map((r) => JSON.stringify(r))
  .join("\n");

const outline = {
  goal: "Rewrite checkout.",
  done: "The payment service.",
  decisions: [],
  didntWork: [],
  next: ["Checkout UI"],
  readFirst: ["src/payments/gateway.ts"],
  questions: [],
};

describe("handoffChecks", () => {
  it("reads the branch, the last commit and the session's context from a real repository", async () => {
    const cwd = repo();
    expect(await handoffChecks(cwd, transcript, null)).toEqual({
      branch: "checkout/payments",
      commit: git(cwd, "rev-parse", "--short", "HEAD"),
      uncommitted: 0,
      tokens: 601_500,
      tests: null,
      pull: null,
    });
  });

  it("adds the session's last test run and the pull request from its branch", async () => {
    const cwd = repo();
    git(cwd, "remote", "add", "origin", "https://dev.azure.com/acme/shop/_git/web");
    const at = "2026-12-16T10:00:00.000Z";
    const test = [
      {
        type: "assistant",
        timestamp: at,
        message: { content: [{ type: "tool_use", id: "a", name: "Bash", input: { command: "npm test" } }] },
      },
      {
        type: "user",
        timestamp: at,
        message: { content: [{ type: "tool_result", tool_use_id: "a", content: "Tests  212 passed (212)" }] },
      },
    ]
      .map((r) => JSON.stringify(r))
      .join("\n");
    expect(await handoffChecks(cwd, test, [])).toMatchObject({
      tests: { command: "npm test", passed: true, count: 212, at: Date.parse(at) },
      pull: "none",
    });
  });

  it("counts a dirty tree as uncommitted, and says none for a detached head or no answer yet", async () => {
    const cwd = repo();
    git(cwd, "checkout", "-q", "--detach");
    writeFileSync(join(cwd, "a.txt"), "changed\n");
    writeFileSync(join(cwd, "new.txt"), "new\n");
    expect(await handoffChecks(cwd, "", null)).toMatchObject({ branch: null, uncommitted: 2, tokens: null });
  });
});

describe("saveHandoff", () => {
  const checks = { branch: "main", commit: "a41c9e2", uncommitted: 0, tokens: 1000, tests: null, pull: null };

  it("saves each handoff after the last in the repository's docs/handoffs, and reads it back", async () => {
    const cwd = repo();
    const first = await saveHandoff(cwd, "Checkout rewrite", outline, checks);
    expect(first).toEqual({
      title: "Checkout rewrite",
      from: 1,
      to: 2,
      outline,
      checks,
      file: join(cwd, "docs", "handoffs", "checkout-rewrite", "1-to-2.md"),
    });
    const second = await saveHandoff(join(cwd, "docs"), "Checkout rewrite", outline, checks);
    expect(second.file).toBe(join(cwd, "docs", "handoffs", "checkout-rewrite", "2-to-3.md"));
  });

  it("keeps git from seeing the handoffs with one line in .git/info/exclude, added once", async () => {
    const cwd = repo();
    await saveHandoff(cwd, "Checkout rewrite", outline, checks);
    await saveHandoff(cwd, "Fix sheet height", outline, checks);
    const exclude = readFileSync(join(cwd, ".git", "info", "exclude"), "utf8");
    expect(exclude.split("\n").filter((l) => l === "/docs/handoffs/")).toHaveLength(1);
    expect(git(cwd, "status", "--porcelain")).toBe("");
    expect(existsSync(join(cwd, ".gitignore"))).toBe(false);
  });

  it("refuses a folder outside git, where there is nowhere to keep it", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "kladler-no-git-"));
    await expect(saveHandoff(cwd, "Loose", outline, checks)).rejects.toThrow("kept in a git repository");
  });
});

describe("editHandoff", () => {
  it("saves the edited outline over the file and keeps its title, phases and Klådler's checks", async () => {
    const checks = { branch: "main", commit: "a41c9e2", uncommitted: 2, tokens: 612_000, tests: null, pull: null };
    const saved = await saveHandoff(repo(), "Checkout rewrite", outline, checks);
    const edited = { ...outline, next: ["Cart summary", "Payment step"], questions: ["Apple Pay in phase 3?"] };
    const back = await editHandoff(saved.file, edited);
    expect(back).toEqual({ ...saved, outline: edited });
    expect(readFileSync(saved.file, "utf8")).toContain("- Cart summary\n- Payment step");
  });
});

describe("handoffReplyOf", () => {
  it("hands on the outline, and throws the fork's own error", () => {
    expect(handoffReplyOf({ type: "done", result: "", structuredOutput: outline })).toEqual(outline);
    expect(() => handoffReplyOf({ type: "failed", error: "Claude's handoff stopped: error_max_turns" })).toThrow(
      "error_max_turns",
    );
    expect(() => handoffReplyOf({ type: "done", result: "" })).toThrow("without its outline");
    expect(() => handoffReplyOf({ type: "written", outline })).toThrow("unexpected reply");
  });
});

describe("answerOf", () => {
  it("hands on the earlier phase's answer, and throws the fork's own error", () => {
    expect(answerOf({ type: "done", result: "  Only network is retried.\n" })).toBe("Only network is retried.");
    expect(() => answerOf({ type: "done", result: "  " })).toThrow("answered with nothing");
    expect(() => answerOf({ type: "failed", error: "The earlier phase answered with nothing" })).toThrow(
      "answered with nothing",
    );
    expect(() => answerOf({ type: "written", outline })).toThrow("unexpected reply");
  });
});

describe("Handoffs", () => {
  function setup(list: SessionInfo[] = [], planned: { file: string; cwd: string; from: string } | null = null) {
    const asked: unknown[] = [];
    const started: { cwd: string; from: string | undefined }[] = [];
    const linked: string[] = [];
    const handoffs = new Handoffs({
      sessions: {
        list: () => list,
        claudeSession: () => null,
        start: async (cwd, _mode, _resume, _fork, _model, link) => {
          started.push({ cwd, from: link?.from });
          return "7";
        },
      },
      plans: {
        after: async () => {
          linked.push("after");
          return null;
        },
        handedOff: async () => {},
        handoffSource: (file) => (planned?.file === file ? { cwd: planned.cwd, from: planned.from } : null),
        isHandoff: () => false,
        openSteps: async () => null,
        link: async () => {
          linked.push("link");
        },
      },
      ask: async (request) => {
        asked.push(request);
        throw new Error("no fork in this test");
      },
      yourPulls: () => null,
      log: openLog(mkdtempSync(join(tmpdir(), "kladler-handoffs-log-")), "main", 100_000),
    });
    return { handoffs, asked, started, linked };
  }

  it("saves over, starts from and reads only the handoffs main knows: never another path the page names", async () => {
    const { handoffs } = setup();
    const file = join(repo(), "a.txt");
    await expect(handoffs.save(file, outline)).rejects.toThrow("Klådler saves only handoffs it wrote.");
    await expect(handoffs.start(file, null, null)).rejects.toThrow("Klådler starts only from handoffs it wrote.");
    await expect(handoffs.read(file)).rejects.toThrow("Klådler reads only handoffs it wrote or started from.");
    await expect(handoffs.read(42)).rejects.toThrow("Klådler reads only handoffs it wrote or started from.");
  });

  it("starts again from a handoff a plan's phase wrote, in that phase's folder, outside the plan run", async () => {
    const cwd = repo();
    const written = await saveHandoff(cwd, "Checkout", outline, await handoffChecks(cwd, transcript, null));
    const { handoffs, started, linked } = setup([], { file: written.file, cwd, from: "phase-2" });
    expect((await handoffs.start(written.file, null, null)).id).toBe("7");
    expect(started).toEqual([{ cwd, from: "phase-2" }]);
    // Outside the plan run: the phases it recorded keep their sessions and handoffs.
    expect(linked).toEqual([]);
  });

  it("reads back the handoff a session started from", async () => {
    const cwd = repo();
    const written = await saveHandoff(cwd, "Checkout", outline, await handoffChecks(cwd, transcript, null));
    const link = { file: written.file, phase: 1, tokens: 10, from: "s", at: 0 };
    const { handoffs } = setup([{ id: "1", cwd, state: "running", startedAt: 0, handoff: link }]);
    expect(await handoffs.read(written.file)).toMatchObject({ file: written.file, title: "Checkout" });
  });

  it("asks only a Claude Code session id, with a question", async () => {
    const { handoffs, asked } = setup();
    await expect(handoffs.ask("../etc", "Why?")).rejects.toThrow("Ask phase N needs a Claude Code session id.");
    await expect(handoffs.ask("0b0d7e5c-1d2e-4f3a-9b8c-7d6e5f4a3b2c", " ")).rejects.toThrow(
      "Ask phase N needs a question.",
    );
    expect(asked).toEqual([]);
  });

  it("writes a handoff only from a session it knows", async () => {
    const { handoffs } = setup();
    await expect(handoffs.write("9")).rejects.toThrow("No session 9");
    await expect(handoffs.write(9)).rejects.toThrow("Klådler got a handoff request it can't read.");
  });

  it("sends a read-only fork request with the handoff schema and time limit when writing a handoff", async () => {
    const cwd = repo();
    const sessionId = "0b0d7e5c-1d2e-4f3a-9b8c-7d6e5f4a3b2c";
    const asked: unknown[] = [];
    const handoffs = new Handoffs({
      sessions: {
        list: () => [{ id: "1", cwd, state: "running", startedAt: 0 }],
        claudeSession: () => sessionId,
        start: async () => "2",
      },
      plans: {
        after: async () => null,
        handedOff: async () => {},
        handoffSource: () => null,
        isHandoff: () => false,
        openSteps: async () => null,
        link: async () => {},
      },
      ask: async (request) => {
        asked.push(request);
        throw new Error("stop after request check");
      },
      yourPulls: () => null,
      log: openLog(mkdtempSync(join(tmpdir(), "kladler-handoffs-log-")), "main", 100_000),
    });
    await expect(handoffs.write("1")).rejects.toThrow("stop after request check");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      cwd,
      resume: sessionId,
      forkSession: true,
      timeoutMs: 5 * 60_000,
      what: "Claude's handoff",
    });
    expect((asked[0] as { schema?: unknown }).schema).toBeDefined();
  });
});

describe("after a phase ends", () => {
  const written = { file: "/repo/docs/handoffs/checkout/2-to-3.md" };
  const ended = (phaseEnd: "auto" | "ask" | "off", last = false) => ({ from: "2", phase: 2, phaseEnd, last });
  function fakes(fail: "write" | "start" | null = null) {
    const calls: string[] = [];
    const handoffs = {
      write: async (id: unknown) => {
        calls.push(`write ${String(id)}`);
        if (fail === "write") throw new Error("The fork stopped");
        const checks = { branch: null, commit: null, uncommitted: 0, tests: null, pull: null, tokens: null };
        return { ...written, title: "Checkout", from: 2, to: 3, outline, checks };
      },
      start: async (file: unknown) => {
        calls.push(`start ${String(file)}`);
        if (fail === "start") throw new Error("No session could start");
        return { id: "9", message: "Go on from the handoff." };
      },
    };
    const sent: unknown[] = [];
    return { handoffs, calls, sent, send: (next: unknown) => sent.push(next), seen: new Set<string>() };
  }

  it("on its own, writes phase N's handoff and then starts phase N+1 from it, once per phase", async () => {
    const { handoffs, calls, sent, send, seen } = fakes();
    await afterPhase(ended("auto"), seen, handoffs, send);
    // The plan file ticking the phase after Claude said it was done ends it a second time.
    await afterPhase(ended("auto"), seen, handoffs, send);
    expect(calls).toEqual(["write 2", `start ${written.file}`]);
    expect(sent).toEqual([{ from: "2", step: "started", id: "9", message: "Go on from the handoff." }]);
  });

  it("starts nothing after the plan's last phase, leaving the card", async () => {
    const { handoffs, calls, sent, send, seen } = fakes();
    await afterPhase(ended("auto", true), seen, handoffs, send);
    expect(calls).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("asks with the handoff sheet, writing nothing; off leaves only the card", async () => {
    const ask = fakes();
    await afterPhase(ended("ask"), ask.seen, ask.handoffs, ask.send);
    expect(ask.calls).toEqual([]);
    expect(ask.sent).toEqual([{ from: "2", step: "ask" }]);
    const off = fakes();
    await afterPhase(ended("off"), off.seen, off.handoffs, off.send);
    expect(off.calls).toEqual([]);
    expect(off.sent).toEqual([]);
  });

  it("says why the handoff or the start failed, with the handoff when it was written", async () => {
    const write = fakes("write");
    await afterPhase(ended("auto"), write.seen, write.handoffs, write.send);
    expect(write.calls).toEqual(["write 2"]);
    expect(write.sent).toEqual([{ from: "2", step: "failed", error: "The fork stopped", file: null }]);
    const start = fakes("start");
    await afterPhase(ended("auto"), start.seen, start.handoffs, start.send);
    expect(start.sent).toEqual([{ from: "2", step: "failed", error: "No session could start", file: written.file }]);
  });
});

describe("a mid-phase handoff", () => {
  it("puts the phase's open checkboxes first, keeps Claude's other steps, and only Claude's once the phase ended", () => {
    const claude = { ...outline, next: ["Fix the cart test I broke", "Pay"] };
    expect(midPhase(claude, ["Cart", "Pay"]).next).toEqual(["Cart", "Pay", "Fix the cart test I broke"]);
    expect(midPhase(outline, ["Cart summary"]).goal).toBe(outline.goal);
    expect(midPhase(outline, null)).toBe(outline);
    expect(midPhase(outline, [])).toBe(outline);
  });
});
