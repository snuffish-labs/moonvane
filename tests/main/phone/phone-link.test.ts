import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhoneLink } from "../../../src/main/phone/phone-link.js";
import { Phones } from "../../../src/main/phone/phones.js";
import { servePhone } from "../../../src/main/phone/serve-phone.js";
import type { Served, TailscaleState } from "../../../src/main/phone/tailscale.js";
import type { PhoneState } from "../../../src/shared/phone.js";

const HOST = "studio-mac.example.ts.net";
let dir: string;
let port: number;
let link: PhoneLink;
let phones: Phones;
let shown: PhoneState[];
let runs: TailscaleState;
let served: Served;
let look: Promise<void>;
const stop = vi.fn(async () => undefined);
const onError = vi.fn();

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "moonvane-phone-"));
  // A port that is free now: the real one may be MoonVane's own on the computer the tests run on.
  const probe = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => probe.once("listening", resolve));
  port = (probe.address() as AddressInfo).port;
  await new Promise((resolve) => probe.close(resolve));
  shown = [];
  runs = { state: "running", host: HOST };
  served = { state: "works" };
  look = Promise.resolve();
  stop.mockClear();
  onError.mockClear();
  phones = new Phones(join(dir, "phones.json"), () => link.tell());
  link = new PhoneLink({
    phones,
    tailscale: { state: () => look.then(() => runs), serve: async () => served, stop },
    webDist: dir,
    port,
    page: {
      shown: () => ({ waiting: [], sessions: [], session: null, card: null }),
      sends: {},
      pushKey: async () => "",
      onOpen: () => undefined,
    },
    onChange: (state) => shown.push(state),
    onError,
  });
});
afterEach(async () => {
  vi.useRealTimers();
  await link.turn(false);
  rmSync(dir, { recursive: true, force: true });
});
const answers = () =>
  fetch(`http://127.0.0.1:${port}/`).then(
    () => true,
    () => false,
  );

it("opens nothing until it is turned on, and closes and takes the address back when it is turned off", async () => {
  await link.look();
  expect(link.state()).toEqual({ tailscale: "off", address: { state: "waiting" }, code: null, phones: [] });
  expect(await answers()).toBe(false);
  await link.turn(true);
  expect(link.state()).toMatchObject({ tailscale: "running", address: { state: "works", host: HOST } });
  expect(await answers()).toBe(true);
  link.offer();
  await link.turn(false);
  expect(link.state()).toEqual({ tailscale: "off", address: { state: "waiting" }, code: null, phones: [] });
  expect(await answers()).toBe(false);
  expect(stop).toHaveBeenCalledWith(HOST, port);
});

it("ends closed when it is turned off while it opens", async () => {
  await Promise.all([link.turn(true), link.turn(false)]);
  expect(await answers()).toBe(false);
  expect(link.state().tailscale).toBe("off");
});

it("takes the address back also when Tailscale went away meanwhile, and tries again until it can", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await link.turn(true);
  runs = { state: "stopped" };
  await link.look();
  // Nothing else can take the port while the setting is on.
  expect(await answers()).toBe(true);
  stop.mockRejectedValueOnce(new Error("Tailscale isn't running."));
  await link.turn(false);
  expect(link.state()).toMatchObject({
    tailscale: "off",
    address: { state: "failed", why: "Tailscale isn't running." },
  });
  vi.advanceTimersByTime(15_000);
  await vi.waitFor(() => expect(link.state().address.state).toBe("waiting"));
  expect(stop).toHaveBeenCalledTimes(2);
});

it("takes back an address a crash left behind, when a phone is paired or another program has the port", async () => {
  await link.start(false);
  expect(stop).not.toHaveBeenCalled();
  await phones.pair(phones.offer().code, "iPhone");
  await link.start(false);
  expect(stop).toHaveBeenCalledOnce();
  const other = createServer().listen(port, "127.0.0.1");
  await new Promise((resolve) => other.once("listening", resolve));
  await link.start(true);
  expect(stop).toHaveBeenCalledTimes(2);
  await new Promise((resolve) => other.close(resolve));
});

it("takes the address back at once on a quit, whatever it was looking at", async () => {
  await link.turn(true);
  let answer = (): void => undefined;
  look = new Promise((resolve) => {
    answer = resolve;
  });
  const looking = link.look();
  const quit = link.quit();
  expect(stop).toHaveBeenCalledOnce();
  answer();
  await Promise.all([looking, quit]);
  expect(await answers()).toBe(false);
});

it("follows a computer that is renamed, by itself", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await link.turn(true);
  runs = { state: "running", host: "desk.example.ts.net" };
  vi.advanceTimersByTime(60_000);
  await vi.waitFor(() => expect(link.state().address).toEqual({ state: "works", host: "desk.example.ts.net" }));
});

it("looks again by itself until Tailscale runs", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  runs = { state: "stopped" };
  await link.turn(true);
  expect(link.state().tailscale).toBe("stopped");
  expect(() => link.offer()).toThrow("The address has to work");
  runs = { state: "running", host: HOST };
  vi.advanceTimersByTime(15_000);
  await vi.waitFor(() => expect(link.state().address.state).toBe("works"));
});

it("says why when another program has the port", async () => {
  const other = createServer().listen(port, "127.0.0.1");
  await new Promise((resolve) => other.once("listening", resolve));
  await link.turn(true);
  expect(link.state().address).toEqual({ state: "failed", why: expect.stringContaining("EADDRINUSE") });
  expect(onError).toHaveBeenCalledOnce();
  await new Promise((resolve) => other.close(resolve));
  await link.look();
  expect(link.state().address.state).toBe("works");
});

it("tells Settings when a phone paired and when a code ran out", async () => {
  await link.turn(true);
  link.offer();
  const code = shown.at(-1)?.code?.code ?? "";
  await phones.pair(code, "iPhone");
  expect(shown.at(-1)).toMatchObject({ code: null, phones: [{ name: "iPhone" }] });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  link.offer();
  expect(shown.at(-1)?.code).not.toBeNull();
  vi.advanceTimersByTime(2 * 60_000);
  expect(shown.at(-1)?.code).toBeNull();
});

it("answers only the Settings window, and opens only Tailscale's pages", async () => {
  const handlers = new Map<string, (e: string, ...args: unknown[]) => unknown>();
  const openExternal = vi.fn(async (_url: string) => undefined);
  servePhone<string>({
    ipcMain: { handle: (channel, fn) => void handlers.set(channel, fn) },
    fromSettings: (e) => e === "settings",
    link,
    openExternal,
  });
  await link.turn(true);
  for (const [channel, fn] of handlers) expect(() => fn("page")).toThrow(`${channel} is only for the Settings window`);
  expect(link.state().code).toBeNull();
  handlers.get("phone:offer")?.("settings");
  expect(link.state().code).not.toBeNull();
  await handlers.get("phone:open-tailscale")?.("settings", "https://evil.example");
  served = { state: "consent", url: "https://login.tailscale.com/f/serve?node=n1" };
  await handlers.get("phone:look")?.("settings");
  await handlers.get("phone:open-tailscale")?.("settings");
  expect(openExternal.mock.calls.flat()).toEqual([
    "https://tailscale.com/download",
    "https://login.tailscale.com/f/serve?node=n1",
  ]);
});
