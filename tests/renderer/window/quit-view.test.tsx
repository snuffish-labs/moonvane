// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionClient, type SessionClientSnapshot } from "../../../src/renderer/session/session-client.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import { goesOnWords, QuitView } from "../../../src/renderer/window/QuitView.js";
import type { Quitting } from "../../../src/shared/quitting.js";
import "../../helpers/setup-ui-sdk.js";

const answer = vi.fn(async () => undefined);
beforeEach(() => {
  answer.mockClear();
  vi.stubGlobal("moonvane", { quit: { answer } });
});
afterEach(cleanup);

const client = new SessionClient(() => ({ readyState: 0, send() {}, close() {} }) as never);
const sessions = ["Cart total", "Refund emails"].map((title, i) => ({
  info: { id: String(i + 1), cwd: "/work/shop", title },
})) as SessionSnapshot[];
const draw = (quitting: Quitting) =>
  render(<QuitView quitting={quitting} views={{ client: () => client }} sessions={sessions} notice={vi.fn()} />);
const two: Quitting = { phase: "asks", sessions: [{ id: "1" }, { id: "2", asks: true }] };

const snap = (state: object, queue = 0) =>
  ({
    ...client.getSnapshot(),
    state: { ...client.getSnapshot().state, ...state },
    queue: Array.from({ length: queue }, (_, i) => ({ id: `q${i}`, text: "Then", images: [] })),
  }) as SessionClientSnapshot;

it("names each session with how it goes on, and until when", async () => {
  draw(two);
  const dialog = await screen.findByRole("dialog", { name: "Quit while 2 sessions are busy?" });
  expect(dialog.textContent).toContain("Cart total");
  expect(dialog.textContent).toContain("Refund emailsWaits for your answer.");
  expect(dialog.textContent).toContain("Start MoonVane again within 10 minutes, or they stop.");
});

it("says what a session does, what your Allow comes to, and that waiting messages go in later", () => {
  expect(goesOnWords({}, snap({ busy: true }, 2))).toBe(
    "Starting. It goes on. Your 2 messages that wait go in once you are back.",
  );
  expect(goesOnWords({}, snap({ busy: false, started: false }, 1))).toBe(
    "Starting. It goes on. Your message that waits goes in once you are back.",
  );
  expect(goesOnWords({ allowed: { runs: "npm run migrate" }, asks: true }, snap({ busy: true }))).toBe(
    "You just allowed npm run migrate. It runs to its end.",
  );
  expect(goesOnWords({ allowed: { starts: 3 } }, snap({ busy: true }))).toBe(
    "You just let it start 3 sessions. They start now, or the card is back when you are.",
  );
  const tests = { id: "t", kind: "shell", description: "npm test", startedAt: 1 } as const;
  const server = { ...tests, id: "s", description: "npm run dev", server: true } as const;
  expect(goesOnWords({ background: [server] }, snap({ started: true }))).toBe(
    "A server it started still runs. It stops once you are back.",
  );
  expect(goesOnWords({ background: [server, tests] }, snap({ started: true }))).toBe(
    "Something it started still runs. It goes on.",
  );
  expect(goesOnWords({ asks: true }, snap({ busy: true }))).toBe(
    "Waits for your answer. The question is still there when you are back.",
  );
  expect(goesOnWords({}, snap({ busy: false, subagents: [{ status: "running" }] }))).toBe(
    "A subagent works on. It goes on.",
  );
});

it("promises nothing for a question that waits for your Send", () => {
  const { queue, ...rest } = snap({ busy: true }, 1);
  expect(goesOnWords({}, { ...rest, queue: queue.map((q) => ({ ...q, held: true })) })).toBe("Starting. It goes on.");
});

it.each([
  ["Enter", {}, "leave"],
  ["d", {}, "later"],
  ["q", { ctrlKey: true }, "now"],
  ["Escape", {}, "stay"],
])("answers on %s", (key, held, to) => {
  draw(two);
  fireEvent.keyDown(document.querySelector(".kd-sheet-body") as Element, { key, ...held });
  expect(answer).toHaveBeenCalledExactlyOnceWith(to);
});

it("says what it waits for once you let them finish, with a way back", () => {
  draw({ ...two, phase: "waits" });
  expect(screen.getByRole("status").textContent).toContain(
    "MoonVane quits when 2 sessions are done. Refund emails waits for your answer.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Don't quit" }));
  fireEvent.click(screen.getByRole("button", { name: "Quit now" }));
  expect(answer.mock.calls).toEqual([["stay"], ["now"]]);
});

it("leaves the other keys to the window: ⌘D, and one that is held down", () => {
  draw(two);
  const body = document.querySelector(".kd-sheet-body") as Element;
  fireEvent.keyDown(body, { key: "d", metaKey: true });
  fireEvent.keyDown(body, { key: "Enter", repeat: true });
  expect(answer).not.toHaveBeenCalled();
});
