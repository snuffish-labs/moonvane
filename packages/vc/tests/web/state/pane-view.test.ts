import { describe, expect, it } from "vitest";
import {
  follow,
  initialPane,
  type PaneState,
  paneReducer,
  paneShown,
  type ServerChange,
} from "../../../src/web/state/pane-view";
import { initialState, reduce, type State } from "../../../src/web/state/state";

const pane = (p: Partial<PaneState> = {}): PaneState => ({ ...initialPane, ...p });
const none: ServerChange = { screenChanged: false, liveRaised: false, threadChanged: false };
const all = { compare: true, screen: true };

describe("pane view", () => {
  it("shows Live over Compare over the screen", () => {
    expect(paneShown(pane({ live: true, compare: { before: "a", after: "b" } }), all)).toBe("live");
    expect(paneShown(pane({ compare: { before: "a", after: "b" } }), all)).toBe("compare");
    expect(paneShown(pane({ compare: { before: "a", after: "b" } }), { ...all, compare: false })).toBe("screen");
    expect(paneShown(pane(), { compare: false, screen: false })).toBeNull();
  });

  it("closing Live goes back to the compare view left open under it", () => {
    let p = paneReducer(pane(), { type: "compare", pair: { before: "a", after: "b" } });
    p = paneReducer(p, { type: "live", open: "toggle" });
    expect(paneShown(p, all)).toBe("live");
    p = paneReducer(p, { type: "live", open: false });
    expect(paneShown(p, all)).toBe("compare");
  });

  it("the sheet keeps the strip open; opening a screen closes the sheet and the finder", () => {
    expect(paneReducer(pane(), { type: "sheet", open: false })).toMatchObject({ strip: true, sheet: false });
    expect(paneReducer(pane({ strip: true, sheet: true, finder: true }), { type: "opened" })).toMatchObject({
      strip: true,
      sheet: false,
      finder: false,
    });
    expect(paneReducer(pane({ strip: false, sheet: true }), { type: "close-sheet" })).toMatchObject({
      strip: false,
      sheet: false,
    });
  });

  it("follows the server: a new screen takes the pane back, but keeps the strip", () => {
    const busy = pane({
      viewing: "x",
      compare: { before: "a", after: "b" },
      live: true,
      strip: true,
      sheet: true,
      finder: true,
    });
    expect(follow(busy, { ...none, screenChanged: true })).toEqual(pane({ strip: true }));
  });

  it("follows the server in order: open_live, a new session", () => {
    expect(follow(pane(), { ...none, liveRaised: true }).live).toBe(true);
    expect(follow(pane({ strip: true, sheet: true, finder: true }), { ...none, threadChanged: true })).toMatchObject({
      strip: false,
      sheet: false,
      finder: false,
    });
  });

  it("is the same object when nothing changed", () => {
    const p = pane({ live: true });
    expect(follow(p, none)).toBe(p);
  });

  it("the reducer applies pane actions, and Claude opening an app brings Live up", () => {
    let s: State = reduce(initialState, { type: "pane", event: { type: "strip", open: true } });
    expect(s.pane.strip).toBe(true);
    s = reduce(s, {
      type: "live",
      live: {
        url: "http://localhost:3000/",
        target: "http://localhost:3000/",
        origin: "http://localhost:3000",
        rev: 1,
        by: "claude",
      },
    });
    expect(s.pane.live).toBe(true);
    s = reduce(s, {
      type: "live",
      live: {
        url: "http://localhost:3000/",
        target: "http://localhost:3000/",
        origin: "http://localhost:3000",
        rev: 2,
        by: "user",
      },
    });
    expect(s.pane.live).toBe(true);
  });
});
