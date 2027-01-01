// What a server's limits hold back, against its real host: new sessions while others work or the plan is used, and all
// of them once nobody has looked for too long.
import { tmpdir } from "node:os";
import { expect, it, onTestFinished, vi } from "vitest";
import { askServer } from "../../src/server/words.js";
import { type Run, server } from "./host.js";

const MINUTE = 60_000;
/** Sessions that were started and haven't heard what on, as after a restart. */
const started = (...tasks: string[]) =>
  tasks.map((first, i) => ({ type: "spawn", id: `s${i + 1}`, cwd: tmpdir(), args: [], trusted: "{}", first }));
const heard = (runs: Run[]) =>
  runs.map(({ told }) => told.flatMap((msg) => (msg as { text?: string }).text ?? []).join(" "));

async function serverWith(tasks: string[], limits: object) {
  const at = server({ sessions: started(...tasks), paused: null, limits });
  await vi.waitFor(() => expect(at.runs.length).toBe(tasks.length));
  return { ...at, works: (i: number, type: "turn" | "idle") => at.runs[i]?.say({ type }) };
}

it("has as many sessions work as may, and the next begin once one is idle or waits for you", async () => {
  const { runs, says, works } = await serverWith(["A", "B", "C", "D"], { atOnce: 2 });
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", "B", "", ""]));
  works(0, "turn");
  works(1, "turn");
  const status = await says("status");
  expect(status).toMatch(/◆ s1 /);
  expect(status).toMatch(/○ s3 .*waits until another is idle/);
  works(0, "idle");
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", "B", "C", ""]));
  works(2, "turn");
  // Nothing of it goes on until you answer.
  runs[1]?.say({ type: "card", card: { id: "c", kind: "question", questions: [] } });
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", "B", "C", "D"]));
  expect(await says("status")).not.toContain("waits until");
});

it("has those that wait begin as soon as more may, and when one that works ends", async () => {
  const { runs, says, works } = await serverWith(["A", "B", "C"], { atOnce: 1 });
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", "", ""]));
  works(0, "turn");
  await says("stop", "s1");
  await says("stop", "s1");
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", "B", ""]));
  expect(await says("limits", "at-once", "none")).toBe("Any number of sessions work at the same time.");
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", "B", "C"]));
});

it("has one that you write to while it waits begin on its task too, and keeps the task until then", async () => {
  const { runs, kept, says, works } = await serverWith(["A", "B"], { atOnce: 1 });
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", ""]));
  works(0, "turn");
  // What you wrote has given it a conversation, without the task.
  runs[1]?.say({ type: "session", id: "its-conversation" });
  await says("status");
  expect(kept.all()[1]?.first).toBe("B");
  works(1, "turn");
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", "B"]));
  expect(kept.all()[1]?.first).toBeUndefined();
});

it("goes by what a session heard last of each of the plan's limits", async () => {
  const { runs, says, works } = await serverWith(["A", "B", "C"], { atOnce: 2 });
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", "B", ""]));
  works(0, "turn");
  works(1, "turn");
  const resetsAt = Date.now() / 1000 + 3600;
  const used = (window: string, utilization: number) => ({ window, utilization, resetsAt, status: "allowed" }) as const;
  runs[0]?.say({ type: "rate-limits", rateLimits: [used("five_hour", 90)] });
  // The older one of this session's own comes along with what it heard now.
  runs[1]?.say({ type: "rate-limits", rateLimits: [used("five_hour", 60), used("seven_day", 20)] });
  works(0, "idle");
  await vi.waitFor(async () => expect(await says("status")).toMatch(/s3 .*waits for the plan's limit/));
  expect(heard(runs)[2]).toBe("");
});

it("starts nothing new once the plan is used up to where you said, until its limit is over", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const { runs, says, works } = await serverWith(["A", "B"], { atOnce: 1, plan: 60 });
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", ""]));
  works(0, "turn");
  const resetsAt = (Date.now() + 30 * MINUTE) / 1000;
  runs[0]?.say({
    type: "rate-limits",
    rateLimits: [{ window: "five_hour", utilization: 61, resetsAt, status: "allowed" }],
  });
  works(0, "idle");
  await vi.waitFor(async () => expect(await says("status")).toMatch(/s2 .*waits for the plan's limit/));
  expect(heard(runs)).toEqual(["A", ""]);
  vi.advanceTimersByTime(31 * MINUTE);
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", "B"]));
});

it("begins what waited for an update that no longer asks", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => void vi.useRealTimers());
  const { runs, command, works } = await serverWith(["A", "B"], { atOnce: 1 });
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", ""]));
  works(0, "turn");
  await askServer({ word: "hold" }, command);
  works(0, "idle");
  vi.advanceTimersByTime(5000);
  expect(heard(runs)).toEqual(["A", ""]);
  vi.advanceTimersByTime(6000);
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A", "B"]));
});

it("pauses what works once nobody has looked for so long, and goes on when somebody does", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const said = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  onTestFinished(() => said.mockRestore());
  const { runs, kept, says, works } = await serverWith(["A"], { hours: 2 });
  await vi.waitFor(() => expect(heard(runs)).toEqual(["A"]));
  works(0, "turn");
  vi.advanceTimersByTime(119 * MINUTE);
  expect(await says("status")).toContain("◆ s1");
  vi.advanceTimersByTime(119 * MINUTE);
  expect(kept.paused).toBeNull();
  vi.advanceTimersByTime(2 * MINUTE);
  expect(kept).toMatchObject({ paused: ["s1"], away: true });
  expect(said).toHaveBeenCalledWith(expect.stringContaining("nobody has looked for 2 h"));
  await vi.waitFor(() => expect(runs[0]?.told).toContainEqual({ type: "stop-turn", beside: true }));
  works(0, "idle");
  expect(await says("status")).not.toContain("paused");
  await vi.waitFor(() => expect(heard(runs)[0]).toContain("I paused you"));
  // With nothing to stop it has no reason to pause.
  vi.advanceTimersByTime(200 * MINUTE);
  expect(kept.paused).toBeNull();
});

it("knows after a restart whether you paused it, which looking doesn't undo", async () => {
  const sessions = started("A").map(({ first: _, ...session }) => session);
  for (const away of [true, false]) {
    const { runs, kept, says } = server({ sessions, paused: ["s1"], away });
    await vi.waitFor(() => expect(runs.length).toBe(1));
    expect(await says("status")).toContain("s1");
    expect(kept.paused).toEqual(away ? null : ["s1"]);
  }
});

it("says each limit and takes only what it can hold", async () => {
  const { kept, says } = server();
  expect(await says("limits")).toBe(
    [
      "3 sessions may work at the same time. One more waits until another is idle.",
      "They go on without you for 8 hours, and then pause until you look.",
      "Nothing new starts once 80% of the plan's 5-hour limit is used.",
    ].join("\n"),
  );
  expect(await says("limits", "at-once", "1", "plan", "90%")).toBe(
    "1 session may work at the same time. One more waits until another is idle.\nNothing new starts once 90% of the plan's 5-hour limit is used.",
  );
  await says("limits", "hours", "always");
  expect(kept.limits).toEqual({ atOnce: 1, hours: null, plan: 90 });
  await expect(says("limits", "memory", "3")).rejects.toThrow("It limits at-once, hours, plan, not memory.");
  for (const [name = "", to = ""] of [
    ["at-once", "0"],
    ["at-once", "always"],
    ["plan", "101"],
    ["plan", "none"],
    ["hours"],
  ])
    await expect(says("limits", name, to)).rejects.toThrow(`${name} takes a`);
  expect(kept.limits).toEqual({ atOnce: 1, hours: null, plan: 90 });
});
