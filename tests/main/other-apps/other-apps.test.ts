import { expect, it, vi } from "vitest";
import { AppGuard } from "../../../src/main/other-apps/guard.js";
import { OtherApps } from "../../../src/main/other-apps/other-apps.js";
import type { OtherAppShown } from "../../../src/shared/other-app.js";

const calculator = { id: "com.apple.calculator", name: "Calculator" };
const notes = { id: "com.apple.Notes", name: "Notes" };
const at = { x: 0.5, y: 0.25, width: 0.2, height: 0.1 };
const seen = "data:image/png;base64,iVBO";

function setUp() {
  const guard = new AppGuard({ hold: async () => undefined }, vi.fn());
  const told: [string, OtherAppShown | null][] = [];
  const apps = new OtherApps(guard, (session, shown) => told.push([session, shown]));
  guard.allow("1", calculator);
  apps.heard("1", { type: "turn" });
  return { guard, apps, told };
}

it("shows what Claude does and where while it does it, and keeps the last picture", async () => {
  const { apps, told } = setUp();
  const use = apps.use("1", calculator, { act: "clicks %", at }, async (_signal, see) => {
    see({ picture: seen });
    return "20";
  });
  await expect(use).resolves.toBe("20");
  expect(told).toEqual([
    ["1", { app: calculator, picture: null, act: "clicks %", at, on: null, using: true }],
    ["1", { app: calculator, picture: seen, act: "clicks %", at, on: null, using: true }],
    ["1", { app: calculator, picture: seen, act: null, at: null, on: null, using: true }],
  ]);
  apps.heard("1", { type: "idle" });
  expect(apps.of("1")).toEqual({ app: calculator, picture: seen, act: null, at: null, on: null, using: false });
});

it("shows nothing of an app the user didn't allow", async () => {
  const { apps, told } = setUp();
  await expect(apps.use("1", notes, { act: "opens Notes" }, async () => "seen")).rejects.toThrow("hasn't allowed");
  expect(told).toEqual([]);
});

it("never shows one app's window as another's", async () => {
  const { guard, apps } = setUp();
  guard.allow("1", notes);
  let late: (seen: { picture: string }) => void = () => undefined;
  await apps.use("1", calculator, { act: "looks" }, async (_signal, see) => {
    see({ picture: seen });
    late = see;
  });
  await apps.use("1", notes, { act: "looks" }, async () => late({ picture: seen }));
  expect(apps.of("1")).toMatchObject({ app: notes, picture: null });
});

it("closes what shows once Claude is done with it, and lets go of a closed session", async () => {
  const { apps, told } = setUp();
  const look = () => apps.use("1", calculator, { act: "looks" }, async () => "seen");
  await look();
  expect(() => apps.close("1")).toThrow("still uses");
  apps.heard("1", { type: "idle" });
  apps.close("1");
  expect(told.at(-1)).toEqual(["1", null]);
  apps.heard("1", { type: "work" });
  await look();
  apps.prune(new Set(["2"]));
  expect(apps.of("1")).toBeNull();
  await expect(look()).rejects.toThrow("hasn't allowed");
});

it("goes on showing what one call does when another ends", async () => {
  const { guard, apps } = setUp();
  guard.allow("1", notes);
  let end: () => void = () => undefined;
  const first = apps.use("1", calculator, { act: "clicks %", at }, () => new Promise<void>((done) => (end = done)));
  await apps.use("1", notes, { act: "types in Notes", at }, async () => {
    end();
    await first;
    expect(apps.of("1")).toMatchObject({ app: notes, act: "types in Notes", at });
  });
});

it("no longer says it uses the app once another turn begins after a stop", async () => {
  const { apps } = setUp();
  await apps.use("1", calculator, { act: "looks" }, async () => "seen");
  apps.heard("1", { type: "work" });
  expect(apps.of("1")?.using).toBe(true);
  apps.heard("1", { type: "interrupted" });
  apps.heard("1", { type: "work" });
  expect(apps.of("1")?.using).toBe(false);
});
