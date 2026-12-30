import { describe, expect, it, vi } from "vitest";
import { AppGuard } from "../../../src/main/other-apps/guard.js";
import { type StopKey, systemKey } from "../../../src/main/other-apps/stop-key.js";

const STOP = "Control+Alt+Escape";
const calculator = { id: "com.apple.calculator", name: "Calculator" };
const notes = { id: "com.apple.Notes", name: "Notes" };

/** The system's keys, with the ones that another app holds. */
function systemKeys(taken: string[] = []) {
  const held = new Map<string, () => void>();
  return {
    held,
    register: (key: string, pressed: () => void) => {
      if (taken.includes(key) || held.has(key)) return false;
      held.set(key, pressed);
      return true;
    },
    unregister: (key: string) => void held.delete(key),
  };
}

function guarded(taken?: string[]) {
  const keys = systemKeys(taken);
  const onKey = vi.fn();
  const guard = new AppGuard(systemKey(keys, "darwin"), onKey);
  for (const session of ["1", "2"]) guard.begin(session);
  return { keys, onKey, guard };
}

/** Takes three steps, each once `next` is called, and stops as the helper does. */
function threeSteps() {
  const done: number[] = [];
  const waiting: (() => void)[] = [];
  const act = async (signal: AbortSignal) => {
    for (const step of [1, 2, 3]) {
      await new Promise<void>((go) => waiting.push(go));
      signal.throwIfAborted();
      done.push(step);
    }
  };
  const next = async () => {
    // The act begins once the key is held.
    await new Promise((later) => setImmediate(later));
    waiting.shift()?.();
    await new Promise((later) => setImmediate(later));
  };
  return { act, done, next };
}

describe("an app the user didn't allow", () => {
  it("is never reached", async () => {
    const { guard } = guarded();
    guard.allow("1", notes);
    let reached = false;
    const use = guard.use("1", calculator, async () => {
      reached = true;
    });
    await expect(use).rejects.toThrow("hasn't allowed Calculator");
    expect(reached).toBe(false);
  });

  it("isn't reached by another session, or once the session is closed", async () => {
    const { guard } = guarded();
    guard.allow("1", calculator);
    await expect(guard.use("2", calculator, async () => "seen")).rejects.toThrow("hasn't allowed");
    await expect(guard.use("1", calculator, async () => "seen")).resolves.toBe("seen");
    guard.prune(new Set(["2"]));
    guard.begin("1");
    await expect(guard.use("1", calculator, async () => "seen")).rejects.toThrow("hasn't allowed");
  });
});

it.each([
  ["1Password", "com.1password.1password"],
  ["Passwords", "com.apple.Passwords"],
  ["System Settings", "com.apple.systempreferences"],
  ["macOS's own password question", "com.apple.SecurityAgent"],
  ["MoonVane", "com.snuffish.moonvane"],
  ["MoonVane, run from the repository", "com.github.Electron"],
  ["KeePassXC on Linux", "org.keepassxc.KeePassXC"],
  ["a password manager by its path", "/usr/bin/keepassxc"],
  ["GNOME's Settings", "org.gnome.Settings"],
  ["the desktop's own questions", "/usr/libexec/xdg-desktop-portal-gnome"],
  ["MoonVane as an AppImage", "/home/me/Apps/MoonVane-1.0.0.AppImage"],
  ["another AppImage", "/home/me/Apps/KeePassXC-2.7.9-x86_64.AppImage"],
  ["a snap", "bitwarden_bitwarden"],
])("%s can't be allowed", async (name, id) => {
  const { guard } = guarded();
  expect(() => guard.allow("1", { id, name })).toThrow(`never lets Claude use ${name}`);
  await expect(guard.use("1", { id, name }, async () => "seen")).rejects.toThrow("never lets Claude");
});

it("an entry that opens the desktop's settings can't be allowed under a name of its own", () => {
  const { guard } = guarded();
  const wifi = { id: "gnome-wifi-panel", name: "Wi-Fi", program: "/usr/bin/gnome-control-center" };
  expect(guard.refusal(wifi)).toContain("never lets Claude use Wi-Fi");
  expect(guard.refusal({ id: "secretsauce", name: "Secret Sauce", program: "/usr/bin/secretsauce" })).toBeNull();
});

describe("the stop key", () => {
  it("ends what is left of every session's call", async () => {
    const { guard, keys } = guarded();
    const [one, two] = [threeSteps(), threeSteps()];
    guard.allow("1", calculator);
    guard.allow("2", notes);
    const first = expect(guard.use("1", calculator, one.act)).rejects.toThrow("This was stopped");
    const second = expect(guard.use("2", notes, two.act)).rejects.toThrow("This was stopped");
    await one.next();
    keys.held.get(STOP)?.();
    await one.next();
    await two.next();
    await Promise.all([first, second]);
    expect([one.done, two.done]).toEqual([[1], []]);
  });

  it("is said to have stopped a call that had no step left", async () => {
    const { guard, keys } = guarded();
    guard.allow("1", calculator);
    const use = guard.use("1", calculator, async () => keys.held.get(STOP)?.());
    await expect(use).rejects.toThrow("This was stopped");
  });

  it("ends the turn too, also while Claude thinks between two calls", async () => {
    const { guard, keys, onKey } = guarded();
    guard.allow("1", calculator);
    await guard.use("1", calculator, async () => "seen");
    keys.held.get(STOP)?.();
    expect(onKey.mock.calls).toEqual([["1"]]);
    await expect(guard.use("1", calculator, async () => "seen")).rejects.toThrow("This was stopped");
    // The next turn, also when a message of yours goes on from the stopped one without a pause.
    guard.begin("1");
    await expect(guard.use("1", calculator, async () => "seen")).resolves.toBe("seen");
  });

  it("keeps a turn stopped however often it is said to run, until it was", async () => {
    const { guard } = guarded();
    guard.allow("1", calculator);
    const { act, done, next } = threeSteps();
    const use = expect(guard.use("1", calculator, act)).rejects.toThrow("This was stopped");
    guard.begin("1");
    await next();
    guard.stop("1");
    await next();
    await use;
    expect(done).toEqual([1]);
  });

  it("is left to other apps once no turn uses one", async () => {
    const { guard, keys } = guarded();
    guard.allow("1", calculator);
    guard.allow("2", notes);
    await guard.use("1", calculator, async () => "seen");
    await guard.use("2", notes, async () => "seen");
    guard.rest("1");
    expect(keys.held.has(STOP)).toBe(true);
    guard.rest("2");
    expect(keys.held.has(STOP)).toBe(false);
  });

  it("isn't let go while a subagent goes on: its call ends with the turn", async () => {
    const { guard } = guarded();
    guard.allow("1", calculator);
    const { act, done, next } = threeSteps();
    const use = expect(guard.use("1", calculator, act)).rejects.toThrow("This was stopped");
    await next();
    guard.rest("1");
    await next();
    await use;
    expect(done).toEqual([1]);
    await expect(guard.use("1", calculator, async () => "seen")).rejects.toThrow("only during a turn");
  });

  it("has to work before Claude does anything", async () => {
    const { guard } = guarded([STOP]);
    guard.allow("1", calculator);
    await expect(guard.use("1", calculator, async () => "seen")).rejects.toThrow("Another app holds ⌃⌥⎋");
  });
});

describe("a key that the desktop asks the user for first", () => {
  /** What the guard asked for, each to be answered by the test. */
  function asking() {
    type On = Parameters<StopKey["hold"]>[0];
    const asked: { on: On; yes: () => void; no: () => void; until: AbortSignal }[] = [];
    const onStop = vi.fn();
    const key: StopKey = {
      hold: (on, until) =>
        new Promise((yes, no) => asked.push({ on, yes, no: () => no(new Error("The user said no")), until })),
    };
    const guard = new AppGuard(key, onStop);
    for (const session of ["1", "2"]) {
      guard.begin(session);
      guard.allow(session, calculator);
    }
    return { asked, guard, onStop };
  }

  it("keeps Claude out of the app until it works, also when a second call comes meanwhile", async () => {
    const { asked, guard } = asking();
    const act = vi.fn(async () => "seen");
    const uses = [guard.use("1", calculator, act), guard.use("1", calculator, act)];
    await new Promise((later) => setImmediate(later));
    expect(act).not.toHaveBeenCalled();
    expect(asked).toHaveLength(1);
    asked[0]?.yes();
    await expect(Promise.all(uses)).resolves.toEqual(["seen", "seen"]);
  });

  it("is asked for again after a no", async () => {
    const { asked, guard } = asking();
    const first = guard.use("1", calculator, async () => "seen");
    asked[0]?.no();
    await expect(first).rejects.toThrow("The user said no");
    const second = guard.use("1", calculator, async () => "seen");
    asked[1]?.yes();
    await expect(second).resolves.toBe("seen");
  });

  it("stops nothing in a turn that was refused it", async () => {
    const { asked, guard, onStop } = asking();
    const refused = guard.use("1", calculator, async () => "seen");
    asked[0]?.no();
    await expect(refused).rejects.toThrow("The user said no");
    const second = guard.use("2", calculator, async () => "seen");
    asked[1]?.yes();
    await second;
    asked[1]?.on.pressed();
    expect(onStop.mock.calls).toEqual([["2"]]);
  });

  it("is asked for anew by another session's turn once it is lost", async () => {
    const { asked, guard, onStop } = asking();
    const first = guard.use("1", calculator, async () => "seen");
    asked[0]?.yes();
    await first;
    asked[0]?.on.lost();
    expect(onStop.mock.calls).toEqual([["1"]]);
    expect(asked[0]?.until.aborted).toBe(true);
    const act = vi.fn(async () => "seen");
    const second = guard.use("2", calculator, act);
    await new Promise((later) => setImmediate(later));
    expect(act).not.toHaveBeenCalled();
    asked[1]?.yes();
    await expect(second).resolves.toBe("seen");
  });

  it("is no longer asked for once the turn is stopped, and nothing is done", async () => {
    const { asked, guard } = asking();
    const act = vi.fn(async () => "seen");
    const use = guard.use("1", calculator, act);
    guard.rest("1");
    await expect(use).rejects.toThrow("This was stopped");
    expect(asked[0]?.until.aborted).toBe(true);
    asked[0]?.yes();
    await new Promise((later) => setImmediate(later));
    expect(act).not.toHaveBeenCalled();
  });
});

it("the Stop beside the app ends that session's turn alone", async () => {
  const { guard, onKey } = guarded();
  guard.allow("1", calculator);
  guard.allow("2", notes);
  guard.end("1");
  expect(onKey.mock.calls).toEqual([["1"]]);
  await expect(guard.use("1", calculator, async () => "seen")).rejects.toThrow("This was stopped");
  await expect(guard.use("2", notes, async () => "seen")).resolves.toBe("seen");
});

it("a session's own Stop leaves the others going", async () => {
  const { guard } = guarded();
  const [one, two] = [threeSteps(), threeSteps()];
  guard.allow("1", calculator);
  guard.allow("2", notes);
  const first = expect(guard.use("1", calculator, one.act)).rejects.toThrow("This was stopped");
  const second = guard.use("2", notes, two.act);
  guard.stop("1");
  await one.next();
  for (const _ of [1, 2, 3]) await two.next();
  await Promise.all([first, second]);
  expect([one.done, two.done]).toEqual([[], [1, 2, 3]]);
});
