import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askOf, Scheduler } from "../../../src/main/schedule/schedules.js";
import { nextOf, type Schedule, type When } from "../../../src/shared/schedule.js";

const at = (day: number, hours: number, minutes = 0) => new Date(2026, 11, day, hours, minutes).getTime();
/** 2026-12-28 is a Monday. */
const MONDAY = 28;
const WEEKDAYS = { days: [1, 2, 3, 4, 5], time: "08:00" };

let file = "";
beforeEach(() => {
  file = join(mkdtempSync(join(tmpdir(), "schedules-")), "schedules.json");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at(MONDAY, 7));
});
afterEach(() => void vi.useRealTimers());

const ask = (when: When) => ({
  ...{ message: "Read new crash reports", folder: "/work/shop", folders: [], mode: "default" as const },
  ...{ model: null, worktree: false, when },
});

/** MoonVane started on the same profile. `goes` has what the last run of each does that isn't over, by its id. */
async function opened({
  keychain = true,
  start = async (_schedule: Schedule): Promise<number> => 0,
  runs: goes = new Map<string, "works" | "waits">(),
} = {}) {
  const ran: string[] = [];
  const errors: string[] = [];
  const limit: { opens: number | null } = { opens: null };
  const told = vi.fn();
  const scheduler = new Scheduler({
    file,
    crypt: {
      encryptStringAsync: async (text) => Buffer.from(text).reverse(),
      decryptStringAsync: async (data) => ({ shouldReEncrypt: false, result: Buffer.from(data).reverse().toString() }),
    },
    canKeep: async () => keychain,
    isSafe: (encrypted) => encrypted.toString() !== "forged",
    start: (schedule) => {
      ran.push(schedule.message);
      return start(schedule);
    },
    goes: (id) => goes.get(id) ?? null,
    fullUntil: () => limit.opens,
    onChange: told,
    onError: (what) => errors.push(what),
  });
  await scheduler.load();
  return { scheduler, ran, errors, goes, limit, told, first: () => scheduler.all().list[0] };
}

describe("when a schedule is next", () => {
  it("is the next of its days, later today or up to a week on", () => {
    expect(nextOf(WEEKDAYS, at(MONDAY, 7))).toBe(at(MONDAY, 8));
    expect(nextOf(WEEKDAYS, at(MONDAY, 8))).toBe(at(MONDAY + 1, 8));
    // After Friday, 2027-01-01.
    expect(nextOf(WEEKDAYS, at(MONDAY + 4, 9))).toBe(at(MONDAY + 7, 8));
    expect(nextOf({ days: [1], time: "08:00" }, at(MONDAY, 9))).toBe(at(MONDAY + 7, 8));
  });

  it("is a single time only until that has passed", () => {
    expect(nextOf({ at: at(MONDAY, 9) }, at(MONDAY, 8))).toBe(at(MONDAY, 9));
    expect(nextOf({ at: at(MONDAY, 9) }, at(MONDAY, 9))).toBeNull();
  });
});

describe("sessions on a schedule", () => {
  it("don't get back a trust that you forgot while a run was starting", async () => {
    const forget = vi.fn(async () => {});
    const { scheduler, first } = await opened({ start: async () => forget().then(() => 1) });
    forget.mockImplementation(() => scheduler.forgetTrust("/work/shop"));
    await scheduler.add({ ...ask(WEEKDAYS), trusted: "print" });
    vi.setSystemTime(at(MONDAY, 8));
    await scheduler.look();
    expect(first()).toMatchObject({ earlier: 1 });
    expect(first()?.trusted).toBeUndefined();
  });

  it("ask for trust again once you forget their folder, unless you said not to load its settings", async () => {
    const { scheduler } = await opened();
    await scheduler.add({ ...ask(WEEKDAYS), trusted: "print" });
    await scheduler.add({ ...ask(WEEKDAYS), trusted: false });
    await scheduler.add({ ...ask(WEEKDAYS), folder: "/work/api", trusted: "other" });
    await scheduler.forgetTrust("/work/shop");
    const again = (await opened()).scheduler;
    expect(again.all().list.map((one) => one.trusted)).toEqual([undefined, false, "other"]);
  });

  it("start when their time comes, and again the next time", async () => {
    const { scheduler, ran, first } = await opened();
    await scheduler.add(ask(WEEKDAYS));
    await scheduler.look();
    expect(ran).toEqual([]);
    vi.setSystemTime(at(MONDAY, 8));
    await scheduler.look();
    await scheduler.look();
    expect(ran).toEqual(["Read new crash reports"]);
    expect(first()?.next).toBe(at(MONDAY + 1, 8));
  });

  it("run once after a launch, however many times were missed", async () => {
    await (await opened()).scheduler.add(ask(WEEKDAYS));
    vi.setSystemTime(at(MONDAY + 3, 10));
    const { scheduler, ran, first } = await opened();
    await scheduler.look();
    await scheduler.look();
    expect(ran).toHaveLength(1);
    expect(first()?.next).toBe(at(MONDAY + 4, 8));
    expect(readFileSync(file, "utf8")).not.toContain("crash");
  });

  it("skip a time that passes while the run before waits for you, so that a no holds", async () => {
    const { scheduler, ran, goes, first } = await opened();
    await scheduler.add(ask(WEEKDAYS));
    const id = first()?.id ?? "";
    goes.set(id, "waits");
    vi.setSystemTime(at(MONDAY, 8));
    await scheduler.look();
    await expect(scheduler.run(id)).rejects.toThrow("last run isn't over");
    const skipped = { at: at(MONDAY, 8), waited: true };
    expect(first()).toMatchObject({ next: at(MONDAY + 1, 8), skipped });
    goes.clear();
    await scheduler.look();
    expect(ran).toEqual([]);
    // Also after a launch, until it runs again.
    const after = await opened();
    expect(after.first()).toMatchObject({ skipped });
    vi.setSystemTime(at(MONDAY + 1, 8));
    await after.scheduler.look();
    expect(after.ran).toHaveLength(1);
    expect(after.first()?.skipped).toBeUndefined();
  });

  it("keep one for a single time that was skipped, which says so and can be run", async () => {
    const { scheduler, goes, first } = await opened();
    await scheduler.add(ask({ at: at(MONDAY, 8) }));
    goes.set(first()?.id ?? "", "works");
    vi.setSystemTime(at(MONDAY, 8));
    await scheduler.look();
    const after = await opened();
    expect(after.first()).toMatchObject({ next: null, skipped: { at: at(MONDAY, 8), waited: false } });
    expect(after.first()?.error).toBeUndefined();
    await after.scheduler.run(after.first()?.id ?? "");
    expect(after.scheduler.all().list).toEqual([]);
  });

  it("wait while the usage limit is full, and run once when it opens", async () => {
    const { scheduler, ran, limit, told, first } = await opened();
    await scheduler.add(ask(WEEKDAYS));
    limit.opens = at(MONDAY, 14, 10);
    vi.setSystemTime(at(MONDAY, 8));
    told.mockClear();
    await scheduler.look();
    await scheduler.look();
    expect(ran).toEqual([]);
    expect(told).toHaveBeenCalledOnce();
    expect(scheduler.all()).toMatchObject({ list: [{ next: at(MONDAY, 8) }], limitOpens: at(MONDAY, 14, 10) });
    limit.opens = null;
    vi.setSystemTime(at(MONDAY, 14, 10));
    await scheduler.look();
    await scheduler.look();
    expect(ran).toHaveLength(1);
    expect(first()?.next).toBe(at(MONDAY + 1, 8));
  });

  it("keep a time that waits for the limit while you write in the run before", async () => {
    const { scheduler, ran, goes, limit, first } = await opened();
    await scheduler.add(ask(WEEKDAYS));
    limit.opens = at(MONDAY, 14, 10);
    vi.setSystemTime(at(MONDAY, 11));
    goes.set(first()?.id ?? "", "works");
    await scheduler.look();
    expect(first()?.skipped).toBeUndefined();
    goes.clear();
    limit.opens = null;
    await scheduler.look();
    expect(ran).toHaveLength(1);
  });

  it("end with Run now where they have a single time, but keep it when the run couldn't start", async () => {
    let broken = true;
    const { scheduler, first } = await opened({
      start: async () => {
        if (broken) throw new Error("/work/shop isn't there");
        return 0;
      },
    });
    await scheduler.add(ask({ at: at(MONDAY, 18) }));
    await scheduler.run(first()?.id ?? "");
    expect(first()).toMatchObject({ next: at(MONDAY, 18), error: "/work/shop isn't there" });
    broken = false;
    await scheduler.run(first()?.id ?? "");
    expect(scheduler.all().list).toEqual([]);
  });

  it("tell the window when the last run comes to work, wait or end, and only then", async () => {
    const { scheduler, goes, told, first } = await opened();
    await scheduler.add(ask(WEEKDAYS));
    const id = first()?.id ?? "";
    told.mockClear();
    scheduler.followRuns();
    expect(told).not.toHaveBeenCalled();
    goes.set(id, "waits");
    scheduler.followRuns();
    scheduler.followRuns();
    expect(told).toHaveBeenCalledOnce();
    expect(scheduler.all().goes).toEqual({ [id]: "waits" });
    goes.clear();
    scheduler.followRuns();
    expect(told).toHaveBeenCalledTimes(2);
    expect(scheduler.all().goes).toBeUndefined();
  });

  it("tell the window that a run ended which it heard of as they were read after a launch", async () => {
    const before = await opened();
    await before.scheduler.add(ask(WEEKDAYS));
    const id = before.first()?.id ?? "";
    const runs = new Map([[id, "waits" as const]]);
    const { scheduler, told } = await opened({ runs });
    runs.clear();
    told.mockClear();
    scheduler.followRuns();
    expect(told).toHaveBeenCalledOnce();
  });

  it("don't say that a run still works once it couldn't start", async () => {
    const { scheduler, told, first } = await opened({ start: () => Promise.reject(new Error("gone")) });
    const goes: unknown[] = [];
    await scheduler.add(ask(WEEKDAYS));
    told.mockImplementation(() => goes.push(scheduler.all().goes));
    const id = first()?.id ?? "";
    await scheduler.run(id);
    expect(goes[0]).toEqual({ [id]: "works" });
    expect(goes.at(-1)).toBeUndefined();
  });

  it("aren't started twice while a start takes long", async () => {
    let ready = (_: number) => {};
    const { scheduler, ran } = await opened({ start: () => new Promise((resolve) => (ready = resolve)) });
    await scheduler.add(ask({ at: at(MONDAY, 8) }));
    vi.setSystemTime(at(MONDAY, 8));
    const looked = scheduler.look();
    await vi.waitFor(() => expect(ran).toHaveLength(1));
    await scheduler.look();
    expect(ran).toHaveLength(1);
    ready(0);
    await looked;
    expect(scheduler.all().list).toEqual([]);
  });

  it("aren't run again after a crash while they started", async () => {
    const { scheduler, ran } = await opened({ start: () => new Promise(() => undefined) });
    await scheduler.add(ask(WEEKDAYS));
    vi.setSystemTime(at(MONDAY, 8));
    void scheduler.look();
    await vi.waitFor(() => expect(ran).toHaveLength(1));
    const after = await opened();
    await after.scheduler.look();
    expect(after.ran).toEqual([]);
  });

  it("say that one for a single time was cut off by a crash as it started, and can run it again", async () => {
    const { scheduler, ran } = await opened({ start: () => new Promise(() => undefined) });
    await scheduler.add(ask({ at: at(MONDAY, 8) }));
    vi.setSystemTime(at(MONDAY, 8));
    void scheduler.look();
    await vi.waitFor(() => expect(ran).toHaveLength(1));
    const after = await opened();
    await after.scheduler.look();
    expect(after.ran).toEqual([]);
    expect(after.first()).toMatchObject({ next: null, error: "MoonVane closed while it was starting." });
    await after.scheduler.run(after.first()?.id ?? "");
    expect(after.scheduler.all().list).toEqual([]);
  });

  it("say why they couldn't start: one for a single time stays, and can be run again", async () => {
    let broken = true;
    const { scheduler, errors, first } = await opened({
      start: async () => {
        if (broken) throw new Error("/work/shop isn't there");
        return 0;
      },
    });
    await scheduler.add(ask({ at: at(MONDAY, 8) }));
    vi.setSystemTime(at(MONDAY, 9));
    await scheduler.look();
    expect(first()).toMatchObject({ next: null, error: "/work/shop isn't there" });
    expect(errors).toEqual(["A scheduled session couldn't start"]);
    broken = false;
    await scheduler.look();
    expect(scheduler.all().list).toHaveLength(1);
    await scheduler.run(first()?.id ?? "");
    expect(scheduler.all().list).toEqual([]);
  });

  it("stay removed, also when that is while they start", async () => {
    let ready = (_: number) => {};
    const { scheduler, ran, first } = await opened({ start: () => new Promise((resolve) => (ready = resolve)) });
    await scheduler.add(ask(WEEKDAYS));
    const running = scheduler.run(first()?.id ?? "");
    await vi.waitFor(() => expect(ran).toHaveLength(1));
    await scheduler.remove(first()?.id ?? "");
    ready(0);
    await running;
    expect((await opened()).scheduler.all()).toEqual({ list: [] });
  });

  it("count the runs that went to History as the next one started, also after a relaunch", async () => {
    const { scheduler, first } = await opened({ start: async () => 1 });
    await scheduler.add(ask(WEEKDAYS));
    await scheduler.run(first()?.id ?? "");
    await scheduler.run(first()?.id ?? "");
    await scheduler.flushed();
    expect((await opened()).first()?.earlier).toBe(2);
  });

  it("refuse a time that has passed", async () => {
    const { scheduler } = await opened();
    await expect(scheduler.add(ask({ at: at(MONDAY, 6) }))).rejects.toThrow("That time has passed");
  });
});

describe("the file with the schedules", () => {
  it("isn't written without a keychain, where a session could give itself a run", async () => {
    const { scheduler, ran } = await opened({ keychain: false });
    await scheduler.add(ask(WEEKDAYS));
    expect(scheduler.all().untilQuit).toBe(true);
    expect(existsSync(file)).toBe(false);
    vi.setSystemTime(at(MONDAY, 8));
    await scheduler.look();
    expect(ran).toHaveLength(1);
  });

  it("says that nothing runs when the keychain is closed at a launch, and keeps what it holds", async () => {
    await (await opened()).scheduler.add(ask(WEEKDAYS));
    const { scheduler, errors } = await opened({ keychain: false });
    expect(errors).toEqual(["MoonVane can't read your scheduled sessions"]);
    await scheduler.add(ask({ at: at(MONDAY, 9) }));
    expect((await opened()).scheduler.all().list).toMatchObject([{ when: WEEKDAYS }]);
  });

  it("runs nothing that something else wrote, and is left as it is", async () => {
    const forged = JSON.stringify({ schedules: Buffer.from("forged").toString("base64") });
    writeFileSync(file, forged);
    const { scheduler, errors } = await opened();
    expect(errors).toEqual(["MoonVane can't read your scheduled sessions"]);
    await scheduler.add(ask(WEEKDAYS));
    expect(readFileSync(file, "utf8")).toBe(forged);
  });
});

describe("what the window asks to schedule", () => {
  it("takes only a mode MoonVane offers, so never bypassPermissions", () => {
    expect(() => askOf({ ...ask(WEEKDAYS), mode: "bypassPermissions" })).toThrow();
    expect(askOf(ask(WEEKDAYS))).toEqual(ask(WEEKDAYS));
  });

  it("refuses a time or a day there isn't", () => {
    for (const when of [{ days: [1], time: "24:00" }, { days: [7], time: "08:00" }, { days: [], time: "08:00" }, null])
      expect(() => askOf({ ...ask(WEEKDAYS), when })).toThrow("A schedule");
  });

  it("preserves a valid provider and refuses an unknown one", () => {
    expect(askOf({ ...ask(WEEKDAYS), provider: "antigravity" })).toEqual({ ...ask(WEEKDAYS), provider: "antigravity" });
    expect(() => askOf({ ...ask(WEEKDAYS), provider: "unknown" })).toThrow("provider");
  });

  it("runs Antigravity schedules even while Claude's usage limit is full, while Claude schedules wait", async () => {
    const { scheduler, ran, limit } = await opened();
    limit.opens = at(MONDAY, 12);
    await scheduler.add({ ...ask(WEEKDAYS), message: "Claude task", provider: "claude" });
    await scheduler.add({ ...ask(WEEKDAYS), message: "Antigravity task", provider: "antigravity" });
    vi.setSystemTime(at(MONDAY, 8));
    await scheduler.look();
    expect(ran).toEqual(["Antigravity task"]);
  });
});
