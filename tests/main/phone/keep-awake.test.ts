import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KeepAwake, LINGER_MS } from "../../../src/main/phone/keep-awake.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const session = (more: Partial<SessionInfo> = {}): SessionInfo => ({
  id: "1",
  link: "link-1",
  cwd: "/work/shop-web",
  state: "running",
  startedAt: 1,
  ...more,
});

function computer() {
  const held = new Set<number>();
  let last = 0;
  const blocker = {
    start: () => {
      last += 1;
      held.add(last);
      return last;
    },
    stop: (id: number) => void held.delete(id),
  };
  const now = { phone: true, phoneAwake: true, busy: 0, sessions: [session()] };
  const awake = new KeepAwake(blocker, { settings: () => now, sessions: () => now.sessions, busy: () => now.busy });
  return (change: Partial<typeof now>) => {
    Object.assign(now, change);
    awake.look();
    return [...held];
  };
}

it("stays awake while sessions are busy, and for a while after in case a coordinator goes on", () => {
  const after = computer();
  expect(after({})).toEqual([]);
  expect(after({ busy: 1 })).toEqual([1]);
  // Still the one hold, or the first would never be let go.
  expect(after({ busy: 2 })).toEqual([1]);
  expect(after({ busy: 0 })).toEqual([1]);
  vi.advanceTimersByTime(LINGER_MS - 1);
  expect(after({ busy: 1 })).toEqual([1]);
  vi.advanceTimersByTime(LINGER_MS);
  expect(after({ busy: 0 })).toEqual([1]);
  // Looking again doesn't start the wait over.
  vi.advanceTimersByTime(LINGER_MS - 1);
  expect(after({})).toEqual([1]);
  vi.advanceTimersByTime(1);
  expect(after({})).toEqual([]);
  expect(after({ busy: 1 })).toEqual([2]);
});

it("counts a session that starts, reads a push or asked you in its chat, and not one that is idle or stopped", () => {
  const asked = { startedBy: "link-0", asked: { question: "Go on?", at: 1 } };
  const holds = (more: Partial<SessionInfo>) => computer()({ sessions: [session(more)] }).length === 1;
  expect([{ state: "starting" }, { readingPush: true }, asked].map((s) => holds(s as Partial<SessionInfo>))).toEqual([
    true,
    true,
    true,
  ]);
  expect([holds({}), holds({ state: "stopped", ...asked })]).toEqual([false, false]);
});

it("lets the computer sleep at once when either switch is turned off", () => {
  for (const off of [{ phone: false }, { phoneAwake: false }]) {
    const after = computer();
    expect(after({ busy: 1 })).toEqual([1]);
    expect(after(off)).toEqual([]);
  }
});
