// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhonePage } from "../../../src/renderer/phone/PhonePage.js";

/** The phone's way in, as src/main/phone/phone-door.ts answers. */
let paired: boolean;
const sent: unknown[] = [];
const text = (body: string, status: number) => new Response(body, { status });

beforeEach(() => {
  paired = false;
  sent.length = 0;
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
  await screen.findByRole("heading", { name: "Paired with studio-mac" });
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
