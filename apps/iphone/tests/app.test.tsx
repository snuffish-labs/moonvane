// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { ANSWER_MS } from "../src/keep-asking";
import { Alert, Camera, CameraView, comeBack, disk, Linking, see, web } from "./native";

const HOST = "studio-mac.example.ts.net";
const ask = vi.fn<typeof fetch>();
const press = (name: string) => act(async () => fireEvent.click(screen.getByRole("button", { name })));
const loads = (title: string) => act(async () => web.shown?.onLoad({ nativeEvent: { title } }));
/** What the web view shows, or null while one of the app's own screens is there. */
const page = () => screen.queryByRole("main")?.textContent ?? null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", ask.mockRejectedValue(new Error("offline")));
  disk.text = null;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("opens the computer whose code it scanned, and that computer again the next time", async () => {
  const first = render(<App />);
  await press("Scan the code");
  await act(async () => see(`https://${HOST}/#7QK4-M2XD`));
  expect(CameraView.dismissScanner).toHaveBeenCalledTimes(1);
  expect(page()).toBe(`https://${HOST}/#7QK4-M2XD`);
  await loads("MoonVane");
  // The page is still the same one: a new address would load it again.
  expect(page()).toBe(`https://${HOST}/#7QK4-M2XD`);
  first.unmount();
  render(<App />);
  expect(page()).toBe(`https://${HOST}/`);
});

it("says once that a code isn't MoonVane's", async () => {
  render(<App />);
  await press("Scan the code");
  await act(async () => see("https://example.com/"));
  await act(async () => see("https://example.com/"));
  expect(Alert.alert).toHaveBeenCalledExactlyOnceWith("That isn't MoonVane's code", expect.any(String));
  expect(page()).toBeNull();
});

it("says where to allow the camera when it may not use it", async () => {
  Camera.requestCameraPermissionsAsync.mockResolvedValueOnce({ granted: false });
  render(<App />);
  await press("Scan the code");
  expect(CameraView.launchScanner).not.toHaveBeenCalled();
  Alert.alert.mock.lastCall?.[2]?.find(({ text }) => text === "Open Settings")?.onPress?.();
  expect(Linking.openSettings).toHaveBeenCalled();
});

it("takes a typed address, and asks again after a wrong one", async () => {
  render(<App />);
  await press("Type it");
  const type = (text: string) =>
    act(async () => Alert.prompt.mock.lastCall?.[2].find((button) => button.text === "Open")?.onPress?.(text));
  await type("example.com");
  expect(Alert.prompt).toHaveBeenLastCalledWith(
    "That isn't MoonVane's address",
    expect.any(String),
    expect.anything(),
    "plain-text",
    "",
    "url",
  );
  await type(HOST);
  expect(page()).toBe(`https://${HOST}/`);
});

it("doesn't keep an address where something else answers", async () => {
  render(<App />);
  await press("Scan the code");
  await act(async () => see(`https://${HOST}/`));
  await loads("Disk station");
  expect(page()).toBeNull();
  expect(Alert.alert).toHaveBeenCalledWith("That isn't MoonVane", `Something else answers at ${HOST}.`);
  expect(disk.text).toBeNull();
});

it("says that it can't reach a computer that stays silent, and shows the page once it answers", async () => {
  disk.text = HOST;
  render(<App />);
  await act(async () => web.shown?.onLoadStart());
  await act(async () => vi.advanceTimersByTimeAsync(ANSWER_MS));
  expect(screen.getByText("Can't reach studio-mac")).toBeTruthy();
  await press("Try again");
  expect(page()).toBeNull();
  ask.mockResolvedValue(new Response());
  await act(async () => comeBack());
  expect(page()).toBe(`https://${HOST}/`);
});

it("waits for a slow page that has begun to come", async () => {
  disk.text = HOST;
  render(<App />);
  await act(async () => web.shown?.onLoadStart());
  await act(async () => web.shown?.onLoadProgress({ nativeEvent: { progress: 0.1 } }));
  await act(async () => web.shown?.onLoadProgress({ nativeEvent: { progress: 0.3 } }));
  await act(async () => vi.advanceTimersByTimeAsync(3 * ANSWER_MS));
  expect(page()).toBe(`https://${HOST}/`);
});

it("doesn't use a code twice, but keeps one that never got there", async () => {
  ask.mockResolvedValue(new Response());
  render(<App />);
  await press("Scan the code");
  await act(async () => see(`https://${HOST}/#7QK4-M2XD`));
  await act(async () => web.shown?.onError());
  await press("Try again");
  expect(page()).toBe(`https://${HOST}/#7QK4-M2XD`);
  await loads("MoonVane");
  await act(async () => web.shown?.onError());
  await press("Try again");
  expect(page()).toBe(`https://${HOST}/`);
});

it("opens Tailscale, or its page in the App Store, and goes back to connect another computer", async () => {
  disk.text = HOST;
  render(<App />);
  await act(async () => web.shown?.onError());
  Linking.openURL.mockRejectedValueOnce(new Error("no such app"));
  await press("Open");
  expect(Linking.openURL.mock.calls.map(([url]) => url)).toEqual([
    "tailscale://",
    "https://apps.apple.com/app/tailscale/id1470499037",
  ]);
  await press("Another computer");
  expect(screen.getByText("Connect to MoonVane")).toBeTruthy();
});
