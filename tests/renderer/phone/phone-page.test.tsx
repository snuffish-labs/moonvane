// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhonePage } from "../../../src/renderer/phone/PhonePage.js";
import type { PhoneList } from "../../../src/shared/phone.js";

/** The phone's way in, as src/main/phone/phone-door.ts answers. */
let paired: boolean;
const sent: unknown[] = [];
const LIST: PhoneList = {
  computer: "studio-mac",
  waiting: [
    { id: "c1", name: "Refund table", line: "Approve Bash: git push", ring: "waiting", at: Date.now() - 4 * 60_000 },
  ],
  sessions: [{ id: "2", name: "Checkout copy", line: "Idle", ring: "idle", at: Date.now() }],
};
/** The page's event streams, newest last. */
let streams: Stream[];
class Stream {
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly path: string) {
    streams.push(this);
    queueMicrotask(() => (paired ? this.say(LIST) : this.onerror?.()));
  }
  say(list: PhoneList) {
    if (!this.closed) this.onmessage?.({ data: JSON.stringify(list) });
  }
  close() {
    this.closed = true;
  }
}
const text = (body: string, status: number) => new Response(body, { status });

beforeEach(() => {
  paired = false;
  sent.length = 0;
  streams = [];
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path === "/api/computer") return paired ? Response.json({ computer: "studio-mac" }) : text("Not paired.", 401);
    const asked: { code: string } = JSON.parse(String(init?.body));
    sent.push(asked);
    if (asked.code !== "7QK4-M2XD") return text("That code doesn't work. Make a new one in MoonVane.", 403);
    paired = true;
    return new Response(null, { status: 204 });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  location.hash = "";
  vi.unstubAllGlobals();
});

it("pairs with the scanned code, only once Pair is pressed", async () => {
  location.hash = "#7QK4-M2XD";
  render(<PhonePage />);
  const code = await screen.findByLabelText<HTMLInputElement>("Code");
  expect(code.value).toBe("7QK4-M2XD");
  // Used up in Safari, it wouldn't pair the page on the Home Screen, which has cookies of its own.
  expect(screen.getByText(/First add this page to your Home Screen/)).toBeDefined();
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Pair" }));
  await screen.findByText("studio-mac · heard from just now");
  expect(sent).toEqual([{ code: "7QK4-M2XD", name: "Phone" }]);
});

it("opens on an empty field when the address holds something else", async () => {
  location.hash = "#%";
  render(<PhonePage />);
  expect((await screen.findByLabelText<HTMLInputElement>("Code")).value).toBe("");
});

it("says why a code didn't work, and keeps it to correct", async () => {
  render(<PhonePage />);
  const code = await screen.findByLabelText<HTMLInputElement>("Code");
  fireEvent.change(code, { target: { value: "7QK4" } });
  fireEvent.click(screen.getByRole("button", { name: "Pair" }));
  expect((await screen.findByRole("alert")).textContent).toContain("That code doesn't work");
  expect(code.value).toBe("7QK4");
});

it("says so when the computer can't be reached, and tries again", async () => {
  const works = fetch;
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Load failed")));
  render(<PhonePage />);
  await screen.findByRole("heading", { name: "Can't reach MoonVane" });
  vi.stubGlobal("fetch", works);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("heading", { name: "Pair this phone" });
});

it("lists what needs you and the sessions, as MoonVane last said them", async () => {
  paired = true;
  render(<PhonePage />);
  expect((await screen.findByText("Refund table")).closest("li")?.textContent).toContain("4 min");
  act(() => streams.at(-1)?.say({ ...LIST, waiting: [] }));
  expect(screen.getByText("Nothing needs you.")).toBeDefined();
  expect(screen.getByText("Checkout copy")).toBeDefined();
});

it("keeps the rows when the network drops, says since when, and goes on by itself", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  paired = true;
  const works = fetch;
  render(<PhonePage />);
  await screen.findByText("Refund table");
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Load failed")));
  act(() => streams.at(-1)?.onerror?.());
  expect((await screen.findByRole("status")).textContent).toMatch(/^Can't reach studio-mac since \d\d.\d\d/);
  expect(screen.getByText("Refund table")).toBeDefined();
  vi.stubGlobal("fetch", works);
  await act(() => vi.advanceTimersByTimeAsync(3000));
  await screen.findByText("studio-mac · heard from just now");
  expect(streams).toHaveLength(2);
});

it("notices a computer that went silent, and asks again at once when the page is shown", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  paired = true;
  render(<PhonePage />);
  await screen.findByText("Refund table");
  vi.stubGlobal("fetch", () => new Promise(() => undefined));
  await act(() => vi.advanceTimersByTimeAsync(40_000));
  expect(streams.at(-1)?.closed).toBe(true);
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(streams).toHaveLength(2));
});

it("goes back to pairing once the phone is removed, and shows no session any more", async () => {
  paired = true;
  render(<PhonePage />);
  await screen.findByText("Refund table");
  paired = false;
  act(() => streams.at(-1)?.onerror?.());
  await screen.findByRole("heading", { name: "Pair this phone" });
  expect(screen.queryByText("Refund table")).toBeNull();
});
