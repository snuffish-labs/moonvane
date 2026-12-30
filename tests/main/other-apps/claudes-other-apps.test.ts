import type { OtherAppCall } from "@moonvane/core/protocol";
import { describe, expect, it, vi } from "vitest";
import type { AppLook, FoundApp } from "../../../src/main/other-apps/app-control.js";
import { ClaudesOtherApps } from "../../../src/main/other-apps/claudes-other-apps.js";
import { AppGuard } from "../../../src/main/other-apps/guard.js";
import { OtherApps } from "../../../src/main/other-apps/other-apps.js";
import type { OtherAppShown } from "../../../src/shared/other-app.js";

const calculator: FoundApp = {
  ...{ id: "com.apple.calculator", name: "Calculator", path: "/System/Applications/Calculator.app" },
  ...{ signer: "apple", running: true },
};
const window: AppLook = {
  ...{ title: "Calculator", look: 5, size: [200, 400], cut: false },
  parts: [
    { role: "AXStaticText", name: "", value: "12", enabled: true, depth: 0, at: [0, 0, 200, 100] },
    { role: "AXButton", name: "7", enabled: true, depth: 0, at: [50, 100, 50, 100] },
  ],
};
const its = { id: calculator.id, name: calculator.name };
const open: OtherAppCall = { tool: "open_other_app", ...its };
const click = (name: string): OtherAppCall => ({
  ...{ tool: "use_other_app", ...its, look: 5 },
  steps: [{ do: "click", on: 1, name }],
});

/** The guard and what shows are the real ones; only what App Control does on a Mac isn't. */
function setUp({ found = [calculator], allowed = true, may = true, pictures = true } = {}) {
  const hands = {
    allows: vi.fn(async () => ({ accessibility: allowed, recording: true })),
    askToBeAllowed: vi.fn(async () => ({ accessibility: false, recording: true })),
    find: vi.fn(async () => found),
    start: vi.fn(async () => undefined),
    look: vi.fn(async (_path: string, _menus?: boolean) => window),
    picture: vi.fn(async () => "data:image/png;base64,iVBO"),
    click: vi.fn(async (_path: string, _part: { name: string }): Promise<void> => undefined),
    fill: vi.fn(async () => undefined),
    scroll: vi.fn(async () => undefined),
    press: vi.fn(async () => undefined),
    type: vi.fn(async () => undefined),
  };
  const guard = new AppGuard({ hold: async () => undefined }, vi.fn());
  const told: (OtherAppShown | null)[] = [];
  const apps = new OtherApps(guard, (_session, shown) => told.push(shown));
  apps.heard("1", { type: "turn" });
  const claudes = new ClaudesOtherApps(
    guard,
    apps,
    pictures ? hands : { ...hands, picture: null, read: hands.look },
    () => may,
  );
  return { claudes, apps, hands, told, ask: (call: OtherAppCall) => claudes.answer("1", call) };
}

it("opens the app you allowed, and says what its window holds with a number for each part", async () => {
  const { ask, hands } = setUp({ found: [{ ...calculator, running: false }] });
  const answer = await ask(open);
  expect(hands.start).toHaveBeenCalledWith(calculator.path);
  expect(answer).toEqual({
    text: expect.stringContaining('Its window "Calculator", look 5:\n[0] static text holds "12"\n[1] button "7"'),
  });
});

it("neither looks nor clicks before you allowed the app", async () => {
  const { ask, hands } = setUp();
  expect(await ask(click("7"))).toEqual({ error: expect.stringContaining("open_other_app first") });
  expect(await ask({ tool: "look_at_other_app", ...its, show: ["picture"] })).toHaveProperty("error");
  expect(hands.click).not.toHaveBeenCalled();
  expect(hands.picture).not.toHaveBeenCalled();
});

it("clicks a part and shows you where, then says what the window holds now", async () => {
  const { ask, hands, told } = setUp();
  await ask(open);
  expect(await ask(click("7"))).toEqual({ text: expect.stringContaining("Its window now") });
  expect(hands.click).toHaveBeenCalledWith(calculator.path, { do: "click", look: 5, on: 1, name: "7" });
  expect(told).toContainEqual(
    expect.objectContaining({ act: "clicks 7", at: { x: 0.25, y: 0.25, width: 0.25, height: 0.25 } }),
  );
});

it("does no step after one that failed, or after you pressed Stop", async () => {
  const { ask, apps, hands } = setUp();
  await ask(open);
  const steps: OtherAppCall = {
    ...{ tool: "use_other_app", ...its, look: 5 },
    steps: ["7", "8", "9"].map((name) => ({ do: "click", on: 1, name })),
  };
  hands.click.mockImplementation(async (_path, { name }) => {
    if (name === "8") throw new Error('[1] is "7" now.');
  });
  expect(await ask(steps)).toEqual({ error: expect.stringMatching(/^Step 2 \(click "8"\) failed: \[1\] is "7" now/) });
  expect(hands.click).toHaveBeenCalledTimes(2);
  hands.click.mockImplementation(async () => apps.heard("1", { type: "interrupted" }));
  expect(await ask(steps)).toEqual({ error: expect.stringContaining("was stopped") });
  expect(hands.click).toHaveBeenCalledTimes(3);
});

it("gives the picture only when Claude asked for it, and always shows it to you", async () => {
  const { ask, told } = setUp();
  await ask(open);
  expect(await ask({ tool: "look_at_other_app", ...its, show: ["window"] })).not.toHaveProperty("picture");
  expect(told.at(-1)).toMatchObject({ picture: "data:image/png;base64,iVBO" });
  expect(await ask({ tool: "look_at_other_app", ...its, show: ["picture"] })).toMatchObject({ picture: "iVBO" });
});

it.each([
  ["is called something else than its card said", { ...calculator, name: "Mail" }, 'is called "Mail"'],
  ["says it is Apple's and isn't", { ...calculator, signer: "ABCDE12345" }, "says it is Apple's"],
  ["can never be allowed", { ...calculator, id: "com.1password.1password" }, "never lets Claude use"],
])("opens no app that %s", async (_why, app, says) => {
  const { ask, hands } = setUp({ found: [{ ...app, running: false }] });
  expect(await ask({ ...open, id: app.id } as OtherAppCall)).toEqual({ error: expect.stringContaining(says) });
  expect(hands.start).not.toHaveBeenCalled();
});

it("wants the path where two apps have one id", async () => {
  const other = { ...calculator, path: "/Applications/Other.app" };
  const { ask } = setUp({ found: [calculator, other] });
  expect(await ask(open)).toEqual({ error: expect.stringContaining("/Applications/Other.app") });
});

it("has macOS ask for a missing permission, and tells Claude which", async () => {
  const { ask, hands } = setUp({ allowed: false });
  expect(await ask(open)).toEqual({ error: expect.stringContaining("under Accessibility in System Settings") });
  expect(hands.askToBeAllowed).toHaveBeenCalledOnce();
});

it("does nothing for a session that may not use other apps", async () => {
  const { ask, hands } = setUp({ may: false });
  expect(await ask({ tool: "find_other_app", what: "Calculator" })).toHaveProperty("error");
  expect(hands.find).not.toHaveBeenCalled();
});

it("forgets what you allowed in a session that is closed", async () => {
  const { ask, apps, claudes } = setUp();
  await ask(open);
  claudes.prune(new Set());
  apps.prune(new Set());
  apps.heard("1", { type: "turn" });
  expect(await ask(click("7"))).toEqual({ error: expect.stringContaining("open_other_app first") });
});

it("reads the menus of an app without a window, and has a running one show a window again", async () => {
  vi.useFakeTimers();
  try {
    const { ask, hands } = setUp();
    hands.look.mockImplementation(async (_path, menus) => {
      if (!menus) throw new Error("The app has no window.");
      return { ...window, title: "" };
    });
    hands.picture.mockRejectedValue(new Error("The app has no window."));
    const opened = ask(open);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await opened).toEqual({ text: expect.stringContaining("It shows no window.\n\nIts menus, look 5:") });
    expect(hands.start).toHaveBeenCalledWith(calculator.path);
    expect(await ask({ tool: "look_at_other_app", ...its, show: ["menus"] })).toEqual({
      text: expect.stringContaining('[1] button "7"'),
    });
  } finally {
    vi.useRealTimers();
  }
});

it("goes by the look Claude names, and by no other", async () => {
  const { ask, hands } = setUp();
  await ask(open);
  expect(await ask({ ...click("7"), look: 4 } as OtherAppCall)).toEqual({
    error: expect.stringContaining("no look 4 of Calculator"),
  });
  expect(hands.click).not.toHaveBeenCalled();
});

it("uses no app under another name than its own, since the card says the name", async () => {
  const { ask, hands } = setUp();
  await ask(open);
  expect(await ask({ ...click("7"), name: "Notes" } as OtherAppCall)).toEqual({
    error: expect.stringContaining('is called "Calculator"'),
  });
  expect(hands.click).not.toHaveBeenCalled();
});

it("opens nothing for a turn you stopped, also when the next has begun", async () => {
  const { ask, apps, hands } = setUp();
  hands.find.mockImplementation(async () => {
    apps.heard("1", { type: "interrupted" });
    apps.heard("1", { type: "turn" });
    return [calculator];
  });
  expect(await ask(open)).toEqual({ error: expect.stringContaining("was stopped") });
  expect(hands.start).not.toHaveBeenCalled();
});

it("shows the window as each step left it, also the step you stopped Claude at", async () => {
  const { ask, apps, hands, told } = setUp();
  await ask(open);
  let clicks = 0;
  hands.picture.mockImplementation(async () => `data:after-${clicks}`);
  hands.click.mockImplementation(async () => {
    clicks += 1;
    if (clicks === 2) apps.heard("1", { type: "interrupted" });
  });
  await ask({
    ...{ tool: "use_other_app", ...its, look: 5 },
    steps: ["7", "7", "7"].map((name) => ({ do: "click", on: 1, name })),
  });
  expect(told).toContainEqual(expect.objectContaining({ picture: "data:after-1" }));
  await vi.waitFor(() => expect(told.at(-1)?.picture).toBe("data:after-2"));
  expect(clicks).toBe(2);
});

it("shows what a step did that failed halfway", async () => {
  const { ask, hands, told } = setUp();
  await ask(open);
  hands.click.mockImplementation(async () => {
    hands.picture.mockResolvedValue("data:a-dialog");
    throw new Error("The app didn't answer.");
  });
  expect(await ask(click("7"))).toHaveProperty("error");
  expect(told.at(-1)?.picture).toBe("data:a-dialog");
});

describe("where there are no pictures of windows", () => {
  const [text, seven] = window.parts;
  if (!text || !seven) throw new Error("The window has two parts");

  it("shows you what Claude reads, with the part it uses marked where that stands now", async () => {
    const { ask, hands, told } = setUp({ pictures: false });
    await ask(open);
    expect(told.at(-1)).toMatchObject({ picture: null, read: { title: "Calculator", parts: window.parts } });
    // The step before moved it down.
    const after = [text, { ...seven, name: "8" }, seven];
    hands.look.mockResolvedValue({ ...window, look: 6, parts: after });
    const sevens = [1, 2].map(() => ({ do: "click" as const, on: 1, name: "7" }));
    expect(await ask({ tool: "use_other_app", ...its, look: 5, steps: sevens })).toHaveProperty("text");
    const marks = told.flatMap((shown) =>
      typeof shown?.on === "number" ? [[shown.on, shown.read?.parts.length]] : [],
    );
    expect(marks).toEqual([
      [1, 2],
      [2, 3],
    ]);
    expect(told.at(-1)).toMatchObject({ read: { parts: after }, on: null });
  });

  it("marks none of two parts with one name once the window holds more", async () => {
    const { ask, hands, told } = setUp({ pictures: false });
    await ask(open);
    hands.look.mockResolvedValue({ ...window, look: 6, parts: [text, seven, seven] });
    const sevens = [1, 2].map(() => ({ do: "click" as const, on: 1, name: "7" }));
    await ask({ tool: "use_other_app", ...its, look: 5, steps: sevens });
    expect(told.filter((shown) => typeof shown?.on === "number")).toHaveLength(1);
  });

  it("tells Claude so when it asks for one", async () => {
    const { ask } = setUp({ pictures: false });
    await ask(open);
    const answer = await ask({ tool: "look_at_other_app", ...its, show: ["picture"] });
    expect(answer).toEqual({ text: expect.stringContaining("no pictures of windows on Linux") });
    // What it did get isn't lost with it.
    const both = await ask({ tool: "look_at_other_app", ...its, show: ["window", "picture"] });
    expect(both).toEqual({ text: expect.stringMatching(/button "7"[\s\S]*no pictures of windows on Linux/) });
  });
});

it("tells Claude that a field holds something it isn't told", async () => {
  const { ask, hands } = setUp();
  hands.look.mockResolvedValue({
    ...window,
    parts: [{ role: "text box", name: "Who", untold: true, enabled: true, depth: 0 }],
  });
  expect(await ask(open)).toEqual({ text: expect.stringContaining('text box "Who" holds something, not told') });
});

it("says why the window can't be read when the app has no menus to read either", async () => {
  vi.useFakeTimers();
  try {
    const { ask, hands } = setUp();
    hands.look.mockImplementation(async (_path, menus) => {
      throw new Error(menus ? "It has no menu bar." : "It tells nothing.");
    });
    const answer = ask(open);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await answer).toEqual({ error: "It tells nothing." });
  } finally {
    vi.useRealTimers();
  }
});
