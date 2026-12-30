// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PhoneSettings } from "../../../src/renderer/settings/Phone.js";
import type { PhoneState } from "../../../src/shared/phone.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const works = { state: "works", host: "studio-mac.example.ts.net" } as const;
function view(first: PhoneState) {
  let tell = (_state: PhoneState): void => undefined;
  const bridge = {
    onChange: (fn: (state: PhoneState) => void) => {
      tell = fn;
      fn(first);
      return () => undefined;
    },
    look: vi.fn(async () => undefined),
    offer: vi.fn(async () => undefined),
    withdraw: vi.fn(async () => undefined),
    remove: vi.fn(async (_id: string) => undefined),
    openTailscale: vi.fn(async () => undefined),
  };
  render(<PhoneSettings bridge={bridge} shownError={(work) => void work} />);
  return { bridge, show: (state: PhoneState) => act(() => tell(state)) };
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("shows no steps while it is off, but still the phones, to remove", () => {
  const phone = { id: "p1", name: "iPhone", pairedAt: Date.now(), seenAt: Date.now() };
  const { bridge } = view({ tailscale: "off", address: { state: "waiting" }, code: null, phones: [phone] });
  expect(screen.queryByText("Set up")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Remove iPhone, Paired .* seen just now$/ }));
  expect(bridge.remove).toHaveBeenCalledWith("p1");
});

it("says when a phone was really seen, also with Settings left open", () => {
  vi.useFakeTimers();
  const start = new Date(2026, 11, 24, 10, 0).getTime();
  vi.setSystemTime(start);
  const at = (seenAt: number): PhoneState => ({
    tailscale: "running",
    address: works,
    code: null,
    phones: [{ id: "p1", name: "iPhone", pairedAt: start, seenAt }],
  });
  const { show } = view(at(start));
  expect(screen.getByText(/seen just now/)).toBeDefined();
  act(() => vi.advanceTimersByTime(3 * 60_000));
  expect(screen.queryByText(/seen just now/)).toBeNull();
  vi.setSystemTime(start + 5 * 3_600_000);
  show(at(start + 5 * 60_000));
  expect(screen.queryByText(/seen just now/)).toBeNull();
});

it("says itself why it couldn't look for Tailscale, and stops saying it once a look works", async () => {
  const { bridge } = view({ tailscale: "looking", address: { state: "waiting" }, code: null, phones: [] });
  bridge.look.mockRejectedValueOnce(new Error("tailscale: permission denied"));
  fireEvent.focus(window);
  expect((await screen.findByRole("alert")).textContent).toBe("tailscale: permission denied");
  await act(async () => void fireEvent.focus(window));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("goes through the steps, each with what it needs from you", () => {
  const base = { code: null, phones: [] };
  const { bridge, show } = view({ ...base, tailscale: "missing", address: { state: "waiting" } });
  press("Get Tailscale");
  show({ ...base, tailscale: "running", address: { state: "consent", url: "https://login.tailscale.com/f/serve" } });
  press("Open Tailscale");
  expect(bridge.openTailscale).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button", { name: "Pair a phone" })).toBeNull();
  show({ ...base, tailscale: "running", address: { state: "failed", why: "Access denied" } });
  expect(screen.getByText("Access denied")).toBeDefined();
  bridge.look.mockClear();
  press("Try again");
  fireEvent.focus(window);
  expect(bridge.look).toHaveBeenCalledTimes(2);
  show({ ...base, tailscale: "running", address: works });
  expect(screen.getByText("This computer is studio-mac.")).toBeDefined();
  press("Pair a phone");
  expect(bridge.offer).toHaveBeenCalledOnce();
});

it("shows the code to scan and to type, and counts down", () => {
  vi.useFakeTimers();
  const code = { code: "7QK4-M2XD", until: Date.now() + 120_000 };
  const { bridge } = view({ tailscale: "running", address: works, code, phones: [] });
  expect(screen.getByRole("img", { name: "Code to scan" })).toBeDefined();
  expect(screen.getByText(/type 7QK4-M2XD\. It runs out in 2:00\./)).toBeDefined();
  act(() => vi.advanceTimersByTime(8000));
  expect(screen.getByText(/runs out in 1:52\./)).toBeDefined();
  press("Cancel");
  expect(bridge.withdraw).toHaveBeenCalledOnce();
});
