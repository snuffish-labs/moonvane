// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { AGAIN_MS, ANSWER_MS } from "../src/keep-asking";
import { Alert, Camera, CameraView, comeBack, disk, Linking, see, told, web } from "./native";

const HOST = "studio-mac.example.ts.net";
const ask = vi.fn<typeof fetch>();
const press = (name: string) => act(async () => fireEvent.click(screen.getByRole("button", { name })));
const loads = (title: string, host = HOST) => act(async () => web.get(host)?.onLoad({ nativeEvent: { title } }));
/** The row of computers, with a star at the one that shows. */
const row = () =>
  screen
    .queryAllByRole("tab")
    .map((tab) => `${tab.getAttribute("aria-label")}${tab.getAttribute("aria-selected") === "true" ? " *" : ""}`);
const tap = (tab: string) => act(async () => fireEvent.click(screen.getByRole("tab", { name: tab })));
/** What the web view shows, or null while one of the app's own screens is there. */
const page = () => screen.queryByRole("main")?.textContent ?? null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", ask.mockRejectedValue(new Error("offline")));
  disk.text = null;
  web.clear();
  told.length = 0;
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
  expect(row()).toEqual([]);
  cleanup();
  render(<App />);
  expect(screen.getByText("Connect to MoonVane")).toBeTruthy();
});

it("says that it can't reach a computer that stays silent, and shows the page once it answers", async () => {
  disk.text = `${HOST}\n${HOST}`;
  render(<App />);
  await act(async () => web.get(HOST)?.onLoadStart());
  await act(async () => vi.advanceTimersByTimeAsync(ANSWER_MS));
  expect(screen.getByText("Can't reach studio-mac")).toBeTruthy();
  await press("Try again");
  expect(page()).toBeNull();
  ask.mockResolvedValue(new Response());
  await act(async () => comeBack());
  expect(page()).toBe(`https://${HOST}/`);
});

it("waits for a slow page that has begun to come", async () => {
  disk.text = `${HOST}\n${HOST}`;
  render(<App />);
  await act(async () => web.get(HOST)?.onLoadStart());
  await act(async () => web.get(HOST)?.onLoadProgress({ nativeEvent: { progress: 0.1 } }));
  await act(async () => web.get(HOST)?.onLoadProgress({ nativeEvent: { progress: 0.3 } }));
  await act(async () => vi.advanceTimersByTimeAsync(3 * ANSWER_MS));
  expect(page()).toBe(`https://${HOST}/`);
});

it("doesn't use a code twice, but keeps one that never got there", async () => {
  ask.mockResolvedValue(new Response());
  render(<App />);
  await press("Scan the code");
  await act(async () => see(`https://${HOST}/#7QK4-M2XD`));
  await act(async () => web.get(HOST)?.onError());
  await press("Try again");
  expect(page()).toBe(`https://${HOST}/#7QK4-M2XD`);
  await loads("MoonVane");
  await act(async () => web.get(HOST)?.onError());
  await press("Try again");
  expect(page()).toBe(`https://${HOST}/`);
});

it("opens Tailscale, or its page in the App Store, and goes back to connect another computer", async () => {
  disk.text = `${HOST}\n${HOST}`;
  render(<App />);
  await act(async () => web.get(HOST)?.onError());
  Linking.openURL.mockRejectedValueOnce(new Error("no such app"));
  await act(async () => fireEvent.click(screen.getByRole("link", { name: "Open Tailscale" })));
  expect(Linking.openURL.mock.calls.map(([url]) => url)).toEqual([
    "tailscale://",
    "https://apps.apple.com/app/tailscale/id1470499037",
  ]);
  await press("Another computer");
  expect(screen.getByText("Connect to MoonVane")).toBeTruthy();
});

const PC = "snuffish-pc.example.ts.net";
const both = `${PC}\n${HOST}\n${PC}`;

it("goes to another computer and back without loading either again, and opens the last one the next time", async () => {
  disk.text = `${HOST}\n${HOST}`;
  const first = render(<App />);
  await loads("MoonVane");
  await press("Connect another computer");
  expect(screen.getByText("Connect to MoonVane")).toBeTruthy();
  await press("Scan the code");
  await act(async () => see(`https://${PC}/#7QK4-M2XD`));
  await loads("MoonVane", PC);
  expect(row()).toEqual(["studio-mac", "snuffish-pc *"]);
  const pages = screen.getAllByRole("main", { hidden: true });
  await tap("studio-mac");
  expect(page()).toBe(`https://${HOST}/`);
  await tap("snuffish-pc");
  expect(page()).toBe(`https://${PC}/#7QK4-M2XD`);
  expect(screen.getAllByRole("main", { hidden: true })).toEqual(pages);
  first.unmount();
  render(<App />);
  expect(row()).toEqual(["studio-mac", "snuffish-pc *"]);
  expect(page()).toBe(`https://${PC}/`);
});

it("says what waits on each computer, until it can't be reached", async () => {
  disk.text = both;
  render(<App />);
  const says = (host: string, data: string) => act(async () => web.get(host)?.onMessage({ nativeEvent: { data } }));
  await says(HOST, "3");
  await says(PC, "1");
  await says(PC, "<b>9</b>");
  expect(row()).toEqual(["studio-mac, 3 need you", "snuffish-pc, 1 needs you *"]);
  await says(PC, "0");
  await act(async () => web.get(HOST)?.onError());
  expect(row()).toEqual(["studio-mac, can't reach", "snuffish-pc *"]);
  // The one that can't be reached is not the one that shows.
  expect(page()).toBe(`https://${PC}/`);
  await tap("studio-mac, can't reach");
  expect(screen.getByText("Can't reach studio-mac")).toBeTruthy();
});

it("asks a computer that doesn't answer on time, whatever the others say", async () => {
  disk.text = both;
  render(<App />);
  await act(async () => web.get(HOST)?.onError());
  await act(async () => vi.advanceTimersByTimeAsync(AGAIN_MS - 1));
  await act(async () => web.get(PC)?.onMessage({ nativeEvent: { data: "2" } }));
  expect(ask).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(ask).toHaveBeenCalledExactlyOnceWith(`https://${HOST}/`, expect.anything());
});

it("loads a computer in the row anew when it is paired again", async () => {
  disk.text = both;
  render(<App />);
  await press("Connect another computer");
  await press("Scan the code");
  await act(async () => see(`https://${HOST}/#AB12-CD34`));
  expect(row()).toEqual(["studio-mac *", "snuffish-pc"]);
  expect(page()).toBe(`https://${HOST}/#AB12-CD34`);
});

it("takes a computer out of the row after a long press and a yes, and shows the other", async () => {
  disk.text = both;
  render(<App />);
  fireEvent.contextMenu(screen.getByRole("tab", { name: "snuffish-pc" }));
  expect(row()).toHaveLength(2);
  await act(async () => Alert.alert.mock.lastCall?.[2]?.find(({ text }) => text === "Remove")?.onPress?.());
  expect(row()).toEqual(["studio-mac *"]);
  cleanup();
  render(<App />);
  expect(row()).toEqual(["studio-mac *"]);
});

it("takes the keyboard from the page it leaves", async () => {
  disk.text = `${HOST}\n${HOST}`;
  render(<App />);
  expect(told).toEqual([]);
  await press("Connect another computer");
  expect(told).toEqual([HOST]);
});

it("opens on the last computer that showed, also when it closed while connecting another", async () => {
  disk.text = both;
  const first = render(<App />);
  await tap("studio-mac");
  await tap("snuffish-pc");
  await press("Connect another computer");
  first.unmount();
  render(<App />);
  expect(row()).toEqual(["studio-mac", "snuffish-pc *"]);
});

it("keeps a computer it knows when something else answers there for a while", async () => {
  disk.text = both;
  render(<App />);
  await loads("Bad gateway", PC);
  expect(screen.getByText("Can't reach snuffish-pc")).toBeTruthy();
  expect(row()).toEqual(["studio-mac", "snuffish-pc, can't reach *"]);
  expect(Alert.alert).not.toHaveBeenCalled();
});

it("marks an offline tab, opens Tailscale, and overlays 3 checks without dropping the loaded page", async () => {
  disk.text = both;
  render(<App />);
  const says = (host: string, data: string) => act(async () => web.get(host)?.onMessage({ nativeEvent: { data } }));
  await says(PC, "offline");
  expect(row()).toEqual(["studio-mac", "snuffish-pc, can't reach *"]);
  expect(page()).toBe(`https://${PC}/`);
  await says(PC, "tailscale");
  expect(Linking.openURL).toHaveBeenCalledWith("tailscale://");
  await says(PC, "checks");
  expect(screen.getByText("Can't reach snuffish-pc")).toBeTruthy();
  // The page stays mounted behind the checklist so Back to list returns to it immediately.
  expect(page()).toBe(`https://${PC}/`);
  await press("Back to list");
  expect(screen.queryByText("Can't reach snuffish-pc")).toBeNull();
  await says(PC, "checks");
  expect(screen.getByText("Can't reach snuffish-pc")).toBeTruthy();
  await says(PC, "2");
  expect(screen.queryByText("Can't reach snuffish-pc")).toBeNull();
  expect(row()).toEqual(["studio-mac", "snuffish-pc, 2 need you *"]);
});

it("waits for the scanner to dismiss before alerting on a wrong code", async () => {
  let dismissed: () => void = () => undefined;
  CameraView.dismissScanner.mockImplementationOnce(
    () =>
      new Promise<undefined>((resolve) => {
        dismissed = () => resolve(undefined);
      }),
  );
  render(<App />);
  await press("Scan the code");
  await act(async () => see("https://example.com/"));
  expect(Alert.alert).not.toHaveBeenCalled();
  await act(async () => dismissed());
  expect(Alert.alert).toHaveBeenCalledExactlyOnceWith("That isn't MoonVane's code", expect.any(String));
});

it("shows Can't reach rather than another site when an HTTP error page also fires onLoad", async () => {
  render(<App />);
  await press("Scan the code");
  await act(async () => see(`https://${HOST}/#7QK4-M2XD`));
  await act(async () => {
    const view = web.get(HOST);
    view?.onHttpError();
    view?.onLoad({ nativeEvent: { title: "502 Bad Gateway" } });
  });
  expect(screen.getByText("Can't reach studio-mac")).toBeTruthy();
  expect(Alert.alert).not.toHaveBeenCalled();
});
