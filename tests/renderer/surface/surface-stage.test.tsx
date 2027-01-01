// @vitest-environment jsdom

import { SurfaceBroker } from "@moonvane/core";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { rightClick } from "../../helpers/right-click.js";
import { renderInApp } from "../../helpers/surface-host.js";
import "../../helpers/setup-ui-sdk.js";
import { ChatColumn } from "../../../src/renderer/chat/ChatColumn.js";
import { parseSurfaceChatMessage } from "../../../src/renderer/chat/UserMessage.js";
import { dispatchHostAction } from "../../../src/renderer/session/host-actions.js";
import { SessionView } from "../../../src/renderer/session/SessionView.js";
import { InlineSurfaceList, SurfaceStage } from "../../../src/renderer/session/SurfaceStage.js";
import { SessionClient, type SessionSocket } from "../../../src/renderer/session/session-client.js";
import {
  extractPartialDataArg,
  extractPartialDslArg,
  extractStreamingHeader,
  extractStreamingPatchTarget,
  STREAMING_TAB_ID,
  SURFACE_EVENTS,
  SurfaceStore,
} from "../../../src/renderer/session/surface-store.js";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";
import { dispatchSurfaceCommand } from "../../../src/renderer/surface/surface-commands.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => undefined;
}

function makeItem(dsl: string, data: Record<string, unknown> = {}, openedAt = 100) {
  const parsed = parseAndValidateSurface(dsl);
  if (!parsed.surface) throw new Error(`Invalid test DSL: ${parsed.diagnostics.map((d) => d.message).join("; ")}`);
  const summary = extractSurfaceSummary(parsed.surface);
  return {
    id: summary.id,
    rev: 1,
    surface: parsed.surface,
    summary,
    data,
    asker: { kind: "main" as const },
    openedAt,
  };
}

describe("a surface tab's right-click menu", () => {
  const tab = (name: string) => screen.getByRole("tab", { name });

  it("pins, unpins and copies the surface it opened on, and shows none", async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    onTestFinished(() => void vi.unstubAllGlobals());
    const store = new SurfaceStore();
    for (const id of ["a", "b", "c", "d"]) {
      const value = makeItem(`surface "${id}" title="Surface ${id}" slot=stage wait=false { text "Hi" }`);
      store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value, timestamp: 1 });
    }
    act(() => store.select("a"));
    renderInApp(<SurfaceStage store={store} onReply={vi.fn()} onAction={vi.fn()} />);
    let menu = await rightClick(tab("Surface b"), /^Surface b$/);
    expect(menu.rows).toEqual(["Pin", "Copy DSL"]);
    menu.pick(/^Copy DSL/);
    expect(writeText.mock.calls[0]?.[0]).toContain('surface "b"');
    expect((await screen.findByRole("status")).textContent).toBe("Copied the DSL");
    expect(tab("Surface a").getAttribute("aria-selected")).toBe("true");
    for (const name of ["Surface b", "Surface c"]) (await rightClick(tab(name), new RegExp(name))).pick(/^Pin/);
    expect([...store.getSnapshot().pinnedIds]).toEqual(["b", "c"]);
    // In the dock now.
    const dock = screen.getByRole("tablist", { name: "Pinned surfaces" });
    menu = await rightClick(within(dock).getByRole("tab", { name: "Surface b" }), /^Surface b$/);
    expect(menu.rows).toEqual(["Unpin", "Copy DSL"]);
    menu.pick(/^Unpin/);
    expect([...store.getSnapshot().pinnedIds]).toEqual(["c"]);
  });
});

describe("extractPartialDslArg, extractPartialDataArg, and extractStreamingHeader", () => {
  it("incrementally decodes partial JSON dsl strings with escapes", () => {
    expect(extractPartialDslArg('{"wait":true')).toBeNull();
    expect(extractPartialDslArg('{"dsl":"surface \\"s1\\" title=\\"Hello\\" {\\n  text \\"Hi')).toBe(
      'surface "s1" title="Hello" {\n  text "Hi',
    );
    expect(extractPartialDslArg('{"dsl":"surface \\"s1\\" { text \\"Done\\" }","wait":true}')).toBe(
      'surface "s1" { text "Done" }',
    );
  });

  it("extracts complete and partial JSON data objects from streaming args", () => {
    expect(extractPartialDataArg('{"dsl":"surface \\"s1\\" {}"}')).toEqual({});
    expect(extractPartialDataArg('{"data":{"done":4,"total":10},"dsl":"surface \\"s1\\" {}"}')).toEqual({
      done: 4,
      total: 10,
    });
    expect(extractPartialDataArg('{"dsl":"surface \\"s1\\" {}","data":{"done":4,"nested":{"ok":true},"pend')).toEqual({
      done: 4,
      nested: { ok: true },
    });
  });

  it("extracts surfaceId, title, and slot from partial DSL headers", () => {
    expect(extractStreamingHeader('surface "quick" title="Approve" slot=inline {\n  text "Go"')).toEqual({
      surfaceId: "quick",
      title: "Approve",
      slot: "inline",
    });
    expect(extractStreamingHeader('surface "dash" title="Build" {')).toEqual({
      surfaceId: "dash",
      title: "Build",
      slot: "stage",
    });
  });
});

describe("SurfaceStore", () => {
  it("streams progressive TOOL_CALL_ARGS preview and transitions smoothly to committed open surface", () => {
    const store = new SurfaceStore();
    store.applyChunk({ type: "TOOL_CALL_START", toolCallId: "tc-1", toolCallName: "mcp__kladler__surface_open" });
    store.applyChunk({
      type: "TOOL_CALL_ARGS",
      toolCallId: "tc-1",
      delta: '{"dsl":"surface \\"live-1\\" title=\\"Streaming Mockup\\" slot=stage {\\n  text \\"Draft',
    });
    expect(store.getSnapshot().streaming?.dsl).toContain("Streaming Mockup");

    const item = makeItem(`surface "live-1" title="Streaming Mockup" slot=stage wait=true { text "Final copy" }`);
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });
    expect(store.getSnapshot().streaming).toBeNull();
    expect(store.getSnapshot().stage).toHaveLength(1);
    expect(store.getSnapshot().waitingCount).toBe(1);
  });

  it("applies STATE_DELTA patches to open surfaces and records closed history", () => {
    const store = new SurfaceStore();
    const item = makeItem(
      `surface "dash" title="Build" slot=stage wait=false { progress value=$data.step max=5 label="Steps" }`,
      { step: 1 },
    );
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });
    store.applyChunk({
      type: "STATE_DELTA",
      delta: [{ op: "replace", path: "/surfaces/dash/step", value: 4 }],
      timestamp: 2,
    });
    expect(store.getSnapshot().stage[0]?.data).toEqual({ step: 4 });

    store.applyChunk({
      type: "CUSTOM",
      name: SURFACE_EVENTS.CLOSE,
      value: { id: "dash", status: "sent", picks: ["a"] },
      timestamp: 3,
    });
    expect(store.getSnapshot().stage).toHaveLength(0);
    expect(store.getSnapshot().history[0]).toMatchObject({ id: "dash", status: "sent", picks: ["a"] });
  });

  it("takes a feed's value from the broker and keeps showing the action that waits on Claude", async () => {
    const store = new SurfaceStore();
    const broker = new SurfaceBroker({ onChunk: (chunk) => void store.applyChunk(chunk) });
    await broker.open({
      dsl: 'surface "a/b" title="Tree" wait=false feeds=["git.status"] { text $data.git.status.branch }',
    });
    store.markActionPending("a/b", "commit");

    broker.feed("a/b", "git.status", { branch: "main" });
    expect(store.getSnapshot().stage[0]?.data).toEqual({ git: { status: { branch: "main" } } });
    expect(store.getSnapshot().pendingActions.get("a/b")).toBe("commit");
  });

  it("sorts open surfaces by confidence (low before medium before high) then oldest first", () => {
    const store = new SurfaceStore();
    const high = makeItem(
      `surface "h" title="High" slot=stage wait=true { recommend "a" confidence=high why="Sure" options { option "a" title="A" {} } }`,
      {},
      10,
    );
    const low = makeItem(
      `surface "l" title="Low" slot=stage wait=true { recommend "a" confidence=low why="Unsure" options { option "a" title="A" {} } }`,
      {},
      20,
    );
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.SNAPSHOT, value: { surfaces: [high, low] }, timestamp: 1 });
    expect(store.getSnapshot().stage.map((s) => s.id)).toEqual(["l", "h"]);
  });
});

describe("SurfaceStore state snapshot and pinning", () => {
  const surface = (id: string, slot: string, openedAt: number, data: Record<string, unknown> = {}) =>
    makeItem(`surface "${id}" title="${id}" slot=${slot} wait=false { text "${id}" }`, data, openedAt);
  const storeWith = (...items: (Omit<ReturnType<typeof surface>, "asker"> & { asker: object })[]) => {
    const store = new SurfaceStore();
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.SNAPSHOT, value: { surfaces: items }, timestamp: 1 });
    return store;
  };
  const ids = (items: readonly { id: string }[]) => items.map((s) => s.id);

  it("restores each surface's $data from a STATE_SNAPSHOT after a reconnect", () => {
    const store = storeWith(surface("a", "stage", 1, { step: 1 }), surface("b", "stage", 2, { step: 1 }));
    const listener = vi.fn();
    store.subscribe(listener);
    const dataOf = () => store.getSnapshot().open.map((s) => s.data);

    const snapshot = { surfaces: { a: { step: 4 }, gone: { step: 9 } } };
    expect(store.applyChunk({ type: "STATE_SNAPSHOT", snapshot })).toBe(true);
    expect(dataOf()).toEqual([{ step: 4 }, { step: 1 }]);
    expect(listener).toHaveBeenCalledTimes(1);

    for (const other of [{ surfaces: { gone: {} } }, { surfaces: { a: 5 } }, { surfaces: null }, null]) {
      expect(store.applyChunk({ type: "STATE_SNAPSHOT", snapshot: other })).toBe(false);
    }
    expect(dataOf()).toEqual([{ step: 4 }, { step: 1 }]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("brings Claude's newest answer forward, but not over a question or for a subagent", () => {
    const store = new SurfaceStore();
    const open = (dsl: string, asker: object = { kind: "main" }) =>
      store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: { ...makeItem(dsl), asker }, timestamp: 1 });
    open('surface "prs" title="Pull requests" wait=false { text "4" }');
    open('surface "flow" title="Login" wait=false { text "form" }');
    expect(store.getSnapshot().activeId).toBe("flow");

    open('surface "side" title="Side" wait=false { text "x" }', { kind: "subagent", id: "t1" });
    expect(store.getSnapshot().activeId).toBe("flow");

    open('surface "ask" title="Ask" wait=true { text "Which?" }');
    open('surface "times" title="Times" wait=false { text "12 s" }');
    expect(store.getSnapshot().activeId).toBe("ask");
  });

  it("comes back from a reload on Claude's newest answer, not a subagent's newer surface", () => {
    const side = { ...surface("side", "stage", 3), asker: { kind: "subagent" as const, id: "t1" } };
    expect(storeWith(surface("a", "stage", 1), surface("b", "stage", 2), side).getSnapshot().activeId).toBe("b");
    expect(storeWith(side).getSnapshot().activeId).toBe("side");
  });

  it("moves a surface to the pinned dock and back, but never an inline one", () => {
    const store = storeWith(surface("a", "stage", 1), surface("b", "stage", 2), surface("c", "inline", 3));
    // A stage that comes back, as after a reload, starts on the newest.
    expect(store.getSnapshot().activeId).toBe("b");
    store.select("a");

    store.pin("a");
    expect(store.getSnapshot()).toMatchObject({ activeId: "b", activePinnedId: "a" });
    expect(ids(store.getSnapshot().pinned)).toEqual(["a"]);
    expect(ids(store.getSnapshot().stage)).toEqual(["b"]);

    store.unpin("a");
    expect(store.getSnapshot()).toMatchObject({ activeId: "a", activePinnedId: null });
    expect(ids(store.getSnapshot().stage)).toEqual(["a", "b"]);

    const listener = vi.fn();
    store.subscribe(listener);
    store.pin("c");
    expect(listener).not.toHaveBeenCalled();
    expect(ids(store.getSnapshot().pinned)).toEqual([]);
    expect(ids(store.getSnapshot().inline)).toEqual(["c"]);
  });

  it("focuses a docked surface with selectPinned, leaving the stage's focus alone", () => {
    const store = storeWith(
      surface("a", "pane", 1),
      surface("b", "pane", 2),
      surface("c", "stage", 3),
      surface("d", "stage", 4),
    );
    store.select("d");
    expect(store.getSnapshot().activePinnedId).toBe("a");
    const listener = vi.fn();
    store.subscribe(listener);

    store.selectPinned("b");
    expect(store.getSnapshot()).toMatchObject({ activePinnedId: "b", activeId: "d" });
    store.selectPinned("b");
    expect(listener).toHaveBeenCalledTimes(1);

    // `select` of a docked id focuses it in the dock, not on the stage.
    store.select("a");
    expect(store.getSnapshot()).toMatchObject({ activePinnedId: "a", activeId: "d" });
  });
});

describe("dispatchHostAction", () => {
  it("routes open-file, open-review, and copy safely and reports invalid arguments", () => {
    const openFile = vi.fn();
    const review = vi.fn();
    const copyText = vi.fn();
    const onError = vi.fn();
    const handlers = { onOpenFile: openFile, onReview: review, copyText, onError };

    dispatchHostAction("open-file", ["src/app.ts", 42], handlers);
    expect(openFile).toHaveBeenCalledWith("src/app.ts", 42);

    dispatchHostAction("open-file", ["src/app.ts:42"], handlers);
    expect(openFile).toHaveBeenLastCalledWith("src/app.ts", 42);

    dispatchHostAction("open-review", [], handlers);
    expect(review).toHaveBeenCalledTimes(1);

    dispatchHostAction("copy", ["git status"], handlers);
    expect(copyText).toHaveBeenCalledWith("git status");

    dispatchHostAction("open-file", [""], handlers);
    expect(onError).toHaveBeenCalledWith("open-file requires a file path");
  });
});

describe("SurfaceStage, InlineSurfaceList, and the session view", () => {
  describe("what you wrote on a surface while another is in front", () => {
    const PLAN = `surface "plan" title="Plan" slot=stage {
      each in=$data.steps { text id="step" $item.name }
    }`;
    const plan = () => makeItem(PLAN, { steps: [{ name: "Build" }, { name: "Ship" }] }, 1);
    const costs = () => makeItem(`surface "costs" title="Costs" slot=stage { text "Costs" }`, {}, 2);
    const written = () => screen.queryByRole("button", { name: "Comment (1)" });
    /** The plan on the stage, with a comment on its second step. */
    const commented = () => {
      const store = new SurfaceStore();
      const open = (value: ReturnType<typeof makeItem>) =>
        store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value, timestamp: 1 });
      const select = (id: string) => act(() => store.select(id));
      const dropFirstStep = () =>
        store.applyChunk({ type: "STATE_DELTA", delta: [{ op: "remove", path: "/surfaces/plan/steps/0" }] });
      open(plan());
      render(<SurfaceStage store={store} onReply={vi.fn()} onAction={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Comment" }));
      fireEvent.click(screen.getByRole("button", { name: "Comment on step[1]" }));
      fireEvent.change(screen.getByLabelText("Comment note for step[1]"), { target: { value: "After the freeze" } });
      return { store, open, select, dropFirstStep };
    };
    const noteOn = (target: string) => {
      fireEvent.click(screen.getByRole("button", { name: "Comment (1)" }));
      fireEvent.click(screen.getByRole("button", { name: `Edit comment on ${target}` }));
      return (screen.getByLabelText(`Comment note for ${target}`) as HTMLInputElement).value;
    };

    it("is there when you go back, on the item it was on, also after a patch behind the other", () => {
      const { store, open, select, dropFirstStep } = commented();
      act(() => void open(costs()));
      select("costs");
      expect(written()).toBeNull();
      act(() => void dropFirstStep());
      select("plan");
      expect(noteOn("step[0]")).toBe("After the freeze");
      // Pinned to the dock, it is drawn anew there, with it.
      act(() => store.pin("plan"));
      expect(written()).toBeTruthy();
    });

    it("follows its item when the patch and the other surface come at once", () => {
      const { store, open, select, dropFirstStep } = commented();
      act(() => {
        dropFirstStep();
        open(costs());
        store.select("costs");
      });
      select("plan");
      expect(noteOn("step[0]")).toBe("After the freeze");
    });

    it("goes when the surface closes, and once it is sent", () => {
      const { store, open, select } = commented();
      act(() => void open(costs()));
      act(() => {
        const value = { id: "plan", status: "closed" };
        store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.CLOSE, value, timestamp: 3 });
        open(plan());
      });
      select("plan");
      expect(written()).toBeNull();

      cleanup();
      const again = commented();
      fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
      act(() => void again.dropFirstStep());
      act(() => void again.open(costs()));
      again.select("costs");
      again.select("plan");
      expect(written()).toBeNull();
    });

    it("is only what came after the last Send, and what that Send left out", () => {
      const { store, open, select, dropFirstStep } = commented();
      fireEvent.click(screen.getByRole("button", { name: "Comment on step[0]" }));
      fireEvent.change(screen.getByLabelText("Comment note for step[0]"), { target: { value: "Which build?" } });
      // Its step goes, so the comment is listed as detached, and Send leaves it out.
      act(() => void dropFirstStep());
      fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
      fireEvent.change(screen.getByLabelText("Note to Claude"), { target: { value: "One more thing" } });
      act(() => void open(costs()));
      act(() => store.select("costs"));
      select("plan");
      expect(screen.getByRole("button", { name: "Comment" })).toBeTruthy();
      expect(screen.getByRole("region", { name: "Detached comments and edits" }).textContent).toContain("Which build?");
      expect(screen.getByLabelText("Note to Claude")).toHaveProperty("value", "One more thing");
    });
  });

  describe("what you picked, scored, mixed and set on a surface while another is in front", () => {
    const OPTION_A = `option "a" title="Tabs" { part "top" { text "Tabs on top" } }`;
    const nav = (optionA = OPTION_A, size = "m") =>
      makeItem(
        `surface "nav" title="Nav" slot=stage wait=true {
          state { compact=false, size="${size}" }
          toggle bind=$ui.compact label="Compact"
          options multi=true mixable=true {
            ${optionA}
            option "b" title="Rail" { part "top" { text "Rail on top" } }
          }
          matrix criteria=["Clarity"] scale=5
        }`,
        {},
        1,
      );
    const costs = () => makeItem(`surface "costs" title="Costs" slot=stage { text "Costs" }`, {}, 2);
    /** The surface with both options picked and scored, the top from Tabs and Compact on. */
    const answered = () => {
      const store = new SurfaceStore();
      const onReply = vi.fn();
      const open = (value: ReturnType<typeof makeItem>) =>
        act(() => store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value, timestamp: 1 }));
      open(nav());
      render(<SurfaceStage store={store} onReply={onReply} onAction={vi.fn()} />);
      fireEvent.click(screen.getByRole("checkbox", { name: /Tabs/ }));
      fireEvent.click(screen.getByRole("checkbox", { name: /Rail/ }));
      fireEvent.change(screen.getByLabelText("Score Tabs on Clarity"), { target: { value: "2" } });
      fireEvent.change(screen.getByLabelText("Score Rail on Clarity"), { target: { value: "4" } });
      fireEvent.change(screen.getByLabelText("Option for top"), { target: { value: "a" } });
      fireEvent.click(screen.getByRole("switch", { name: "Compact" }));
      const awayAndBack = (behind?: () => void) => {
        open(costs());
        act(() => store.select("costs"));
        if (behind) act(behind);
        act(() => store.select("nav"));
      };
      const patch = ({ surface, summary }: ReturnType<typeof makeItem>) => {
        const value = { id: "nav", rev: 2, surface, summary, data: {} };
        store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.PATCH, value, timestamp: 2 });
      };
      const send = () => {
        fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
        return onReply.mock.lastCall![1];
      };
      return { awayAndBack, patch, send };
    };

    it("is there when you go back, and goes with the reply", () => {
      const { awayAndBack, send } = answered();
      awayAndBack();
      expect(send()).toEqual({
        surfaceId: "nav",
        pick: ["a", "b"],
        scores: { a: { Clarity: 2 }, b: { Clarity: 4 } },
        mix: { top: "a" },
        ui: { compact: true },
      });
    });

    it("leaves out an option a patch took away, behind another surface or in front", () => {
      const left = { surfaceId: "nav", pick: ["b"], scores: { b: { Clarity: 4 } }, ui: { compact: true } };
      const behind = answered();
      behind.awayAndBack(() => behind.patch(nav("")));
      expect(behind.send()).toEqual(left);

      cleanup();
      const inFront = answered();
      act(() => inFront.patch(nav("")));
      expect(inFront.send()).toEqual(left);
    });

    it("takes a new default from a patch for what you didn't set", () => {
      const { awayAndBack, patch, send } = answered();
      awayAndBack(() => patch(nav(OPTION_A, "l")));
      expect(send().ui).toEqual({ compact: true });
    });

    it("doesn't come back once a reply took it, but what you changed after that does", () => {
      const { awayAndBack, send } = answered();
      send();
      fireEvent.change(screen.getByLabelText("Score Rail on Clarity"), { target: { value: "5" } });
      awayAndBack();
      expect(send()).toEqual({ surfaceId: "nav", scores: { b: { Clarity: 5 } } });
    });
  });

  describe("the tokens you changed on a surface while another is in front", () => {
    const card = (tokens: string) => makeItem(`surface "card" title="Card" wait=true { tokens { ${tokens} } }`, {}, 1);
    const costs = () => makeItem(`surface "costs" title="Costs" slot=stage { text "Costs" }`, {}, 2);
    const TOKENS = `--gap "8px"\n--radius "4px"`;
    /** The card on the stage, carrying the gap from your reply to the revision before it. */
    const shown = () => {
      const store = new SurfaceStore();
      const onReply = vi.fn();
      const open = (value: ReturnType<typeof makeItem>) =>
        act(() => store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value, timestamp: 1 }));
      const previous = { ...card(TOKENS), previousReply: { surfaceId: "card", tokens: { "--gap": "12px" } } };
      open(previous);
      render(<SurfaceStage store={store} onReply={onReply} onAction={vi.fn()} />);
      const panel = () => fireEvent.click(screen.getByRole("button", { name: /^Tokens/ }));
      panel();
      const awayAndBack = (now?: ReturnType<typeof makeItem>) => {
        open(costs());
        act(() => store.select("costs"));
        if (now) {
          const value = { id: "card", rev: 2, surface: now.surface, summary: now.summary, data: {} };
          act(() => store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.PATCH, value, timestamp: 2 }));
        }
        act(() => store.select("card"));
        panel();
      };
      const change = (name: string, value: string) =>
        fireEvent.change(screen.getByLabelText(`Token --${name}`), { target: { value } });
      const send = () => {
        fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
        return onReply.mock.lastCall![1].tokens;
      };
      return { awayAndBack, change, send };
    };

    it("are there when you go back, less one the surface no longer has", () => {
      const { awayAndBack, change, send } = shown();
      change("radius", "6px");
      awayAndBack();
      expect(send()).toEqual({ "--gap": "12px", "--radius": "6px" });

      cleanup();
      const patched = shown();
      patched.change("radius", "6px");
      patched.awayAndBack(card(`--gap "8px"`));
      expect(patched.send()).toEqual({ "--gap": "12px" });
    });

    it("stay reset, at the value a patch gives them meanwhile", () => {
      const { awayAndBack, send } = shown();
      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      awayAndBack();
      expect(send()).toBeUndefined();

      cleanup();
      const patched = shown();
      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      patched.awayAndBack(card(`--gap "10px"`));
      expect(patched.send()).toBeUndefined();
    });

    it("don't come back once a reply took them, but what you changed after that does", () => {
      const { awayAndBack, change, send } = shown();
      change("radius", "6px");
      send();
      change("gap", "16px");
      awayAndBack();
      expect(send()).toEqual({ "--gap": "16px" });
    });
  });

  it("renders streaming previews and committed surfaces with reply and live actions", () => {
    const store = new SurfaceStore();
    const onReply = vi.fn();
    const onAction = vi.fn();
    const onReview = vi.fn();

    store.applyChunk({ type: "TOOL_CALL_START", toolCallId: "t1", toolCallName: "surface_open" });
    store.applyChunk({
      type: "TOOL_CALL_ARGS",
      toolCallId: "t1",
      delta: '{"dsl":"surface \\"s1\\" title=\\"Streaming Title\\" slot=stage { text \\"Partial body\\""}',
    });

    const { rerender } = render(
      <SurfaceStage store={store} onReply={onReply} onAction={onAction} hostActions={{ onReview }} />,
    );
    expect(screen.getByText("Streaming surface preview…")).toBeTruthy();
    expect(screen.getByText("Streaming Title")).toBeTruthy();

    const committed = makeItem(`
      surface "s1" title="Choose Nav" slot=stage wait=true {
        recommend "top" confidence=medium why="Cleaner hierarchy"
        options {
          option "top" title="Top nav" recommended=true { button label="Inspect diff" on-click=open-review() }
          option "side" title="Side nav" { text "Sidebar links" }
        }
      }
    `);
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: committed, timestamp: 10 });
    rerender(<SurfaceStage store={store} onReply={onReply} onAction={onAction} hostActions={{ onReview }} />);

    fireEvent.click(screen.getByRole("button", { name: "Inspect diff" }));
    expect(onReview).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Accept↵" }));
    expect(onReply).toHaveBeenCalledTimes(1);
    expect(onReply.mock.calls[0]?.[0]).toBe("s1");
    expect(onReply.mock.calls[0]?.[2]).toContain('pick "top"');
  });

  it("renders inline surfaces inside the session view and sends its clicks over SessionClient", async () => {
    const sent: string[] = [];
    const socket: SessionSocket = {
      readyState: 1,
      send: (text) => sent.push(text),
      close: () => undefined,
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    };
    const client = new SessionClient(() => socket);
    client.open();
    socket.onopen?.();
    client.handleInbound({
      type: "hello",
      threadId: "t1",
      auth: "subscription",
      busy: false,
      stopped: false,
      cards: [],
      messages: [],
    });

    const inlineItem = makeItem(`
      surface "inline-check" title="Quick Check" slot=inline wait=false feeds=["git.diffStat"] {
        button label="Run tests" on-click=emit("run-tests", "unit")
        button label="Refresh" on-click=refresh()
      }
    `);
    client.handleInbound({
      type: "chunk",
      chunk: { type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: inlineItem, timestamp: 1 },
    });

    render(
      <SessionView
        sessionId="s1"
        client={client}
        visible
        onReview={() => undefined}
        starting={() => null}
        chat={(props) => (
          <ChatColumn
            empty={{ cwd: "/r", read: () => new Promise(() => {}), onReview: vi.fn(), onContinue: vi.fn() }}
            {...props}
            onReview={() => undefined}
            handoff={undefined}
            onOpenHandoff={() => undefined}
            askPhase={async () => ""}
            watchPhases={() => () => undefined}
            follow={{ watch: () => () => undefined, link: vi.fn(), move: vi.fn(), answer: vi.fn() }}
            watchWaits={() => () => undefined}
            onWriteHandoff={() => undefined}
            onReviewPlan={() => undefined}
            onAsked={() => undefined}
            onItsOwn={false}
            onStop={() => undefined}
          />
        )}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Run tests" }));
    expect(sent.map((s) => JSON.parse(s))).toContainEqual({
      type: "surface-action",
      id: "inline-check",
      action: "run-tests",
      payload: "unit",
      ui: {},
    });

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(JSON.parse(sent.at(-1) ?? "")).toEqual({ type: "surface-refresh", id: "inline-check" });
  });

  it("renders nothing for InlineSurfaceList when no inline surfaces exist", () => {
    const store = new SurfaceStore();
    const { container } = render(
      <InlineSurfaceList inert={false} store={store} onReply={() => undefined} onAction={() => undefined} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("keeps open stage surfaces visible while another surface streams and shows a streaming tab", () => {
    const store = new SurfaceStore();
    const openItem = makeItem(`surface "open-1" title="Current Plan" slot=stage wait=false { text "Keep reading" }`);
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: openItem, timestamp: 1 });

    store.applyChunk({ type: "TOOL_CALL_START", toolCallId: "tc-stream", toolCallName: "surface_open" });
    store.applyChunk({
      type: "TOOL_CALL_ARGS",
      toolCallId: "tc-stream",
      delta: '{"dsl":"surface \\"next-1\\" title=\\"Incoming\\" slot=stage { text \\"Preview body\\""}',
    });

    const { rerender } = render(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
    expect(screen.getByText("Keep reading")).toBeTruthy();
    const streamTab = screen.getByRole("tab", { name: /Incoming/i });
    fireEvent.click(streamTab);
    expect(store.getSnapshot().activeId).toBe(STREAMING_TAB_ID);

    rerender(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
    expect(screen.getByText("Streaming surface preview…")).toBeTruthy();
    expect(screen.getByText("Preview body")).toBeTruthy();
  });

  it("routes inline streaming previews to InlineSurfaceList without hiding stage surfaces", () => {
    const store = new SurfaceStore();
    const stageItem = makeItem(`surface "stage-1" title="Stage" slot=stage wait=false { text "Stage stays up" }`);
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: stageItem, timestamp: 1 });
    store.applyChunk({ type: "TOOL_CALL_START", toolCallId: "tc-in", toolCallName: "surface_open" });
    store.applyChunk({
      type: "TOOL_CALL_ARGS",
      toolCallId: "tc-in",
      delta: '{"dsl":"surface \\"in-1\\" title=\\"Quick Inline\\" slot=inline { text \\"Inline draft\\""}',
    });

    render(
      <>
        <SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />
        <InlineSurfaceList inert={false} store={store} onReply={() => undefined} onAction={() => undefined} />
      </>,
    );
    expect(screen.getByText("Stage stays up")).toBeTruthy();
    expect(screen.getByText("Inline draft")).toBeTruthy();
  });

  it("preserves local $ui tab state and note across surface_patch rev updates", () => {
    const store = new SurfaceStore();
    const dsl = `
      surface "dash" title="CI" slot=stage wait=true {
        state { tab="all" }
        tabs bind=$ui.tab items=["all", "failed"]
        when "$ui.tab == 'failed'" {
          text "Only failures shown"
        }
        progress value=$data.done max=10 label="Tests"
      }
    `;
    const item = makeItem(dsl, { done: 2 });
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });

    const { rerender } = render(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
    fireEvent.click(screen.getByRole("tab", { name: "failed" }));
    expect(screen.getByText("Only failures shown")).toBeTruthy();

    const patched = makeItem(dsl, { done: 7 });
    store.applyChunk({
      type: "CUSTOM",
      name: SURFACE_EVENTS.PATCH,
      value: { id: "dash", rev: 2, surface: patched.surface, summary: patched.summary, data: { done: 7 } },
      timestamp: 2,
    });
    rerender(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
    expect(screen.getByText("Only failures shown")).toBeTruthy();
    expect(screen.getByText(/Main session, revision 2/)).toBeTruthy();
  });

  it("shows a patch's new nodes under the ids main gave them, while another surface streams", async () => {
    const store = new SurfaceStore();
    // Each chunk crosses the process as JSON.
    const broker = new SurfaceBroker({ onChunk: (c) => store.applyChunk(JSON.parse(JSON.stringify(c))) });
    await broker.open({ dsl: 'surface "s" title="S" wait=false { vstack id="v" { text id="old" "a"; text "b" } }' });
    store.applyChunk({ type: "TOOL_CALL_START", toolCallId: "tc", toolCallName: "surface_open" });
    store.applyChunk({ type: "TOOL_CALL_ARGS", toolCallId: "tc", delta: '{"dsl":"surface \\"next\\" { text \\"Dra' });

    broker.patch('patch "s" { remove @old; append @v { text id="named" "c"; text "d" } }');
    const shown = store.getSnapshot().open[0]?.surface;
    expect(shown).toEqual(broker.snapshot()[0]?.surface);
    expect(store.getSnapshot().streaming?.surfaceId).toBe("next");

    expect(broker.patch('patch "s" { set @named.tone loud }').ok).toBe(false);
    expect(store.getSnapshot().open[0]).toMatchObject({ rev: 2, surface: shown });

    if (!shown) throw new Error("the store has no surface");
    render(<SurfaceRenderer surface={shown} />);
    const idOf = (text: string) => screen.getByText(text).closest("[data-node-id]")?.getAttribute("data-node-id");
    expect([idOf("b"), idOf("c"), idOf("d")]).toEqual(["v.text-1", "named", "v.text-2"]);
  });

  it("collapses answered inline surfaces into an expandable decision pill", () => {
    const store = new SurfaceStore();
    const inlineItem = makeItem(`
      surface "inline-pick" title="Cache strategy" slot=inline wait=true {
        options {
          option "lru" title="In-memory LRU" { text "Fast local cache" }
        }
      }
    `);
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: inlineItem, timestamp: 1 });
    store.applyChunk({
      type: "CUSTOM",
      name: SURFACE_EVENTS.CLOSE,
      value: { id: "inline-pick", status: "sent", picks: ["lru"] },
      timestamp: 2,
    });

    render(<InlineSurfaceList inert={false} store={store} onReply={() => undefined} onAction={() => undefined} />);
    const pill = screen.getByRole("button", { name: /Cache strategy.*Picked: lru/i });
    expect(pill).toBeTruthy();
    expect(screen.queryByText("Fast local cache")).toBeNull();

    fireEvent.click(pill);
    expect(screen.getByText("Fast local cache")).toBeTruthy();
  });

  it("handles SURFACE_COMMAND palette actions scoped by sessionId and Shift+R shortcut", () => {
    const store = new SurfaceStore();
    const prev = makeItem(`
      surface "v1" title="Strategy" slot=stage wait=true {
        text id="old-copy" "Old draft"
      }
    `);
    const item = {
      ...makeItem(`
        surface "v2" title="Strategy" slot=stage wait=true replaces="v1" {
          recommend "a" confidence=medium why="Fastest path"
          options {
            option "a" title="Option A" recommended=true { text id="a-copy" "A body" }
            option "b" title="Option B" { text id="b-copy" "B body" }
          }
        }
      `),
      previousSurface: prev.surface,
    };
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });

    const onReply = vi.fn();
    const copyText = vi.fn();
    render(
      <SurfaceStage
        store={store}
        sessionId="sess-1"
        onReply={onReply}
        onAction={() => undefined}
        hostActions={{ copyText }}
      />,
    );

    // Commands targeting another session are ignored.
    act(() => dispatchSurfaceCommand({ kind: "toggle-comment" }, "sess-other"));
    expect(screen.queryByRole("button", { name: /Comment on/i })).toBeNull();

    // Matching session toggles comment mode.
    act(() => dispatchSurfaceCommand({ kind: "toggle-comment" }, "sess-1"));
    expect(screen.getAllByRole("button", { name: /Comment on/i }).length).toBeGreaterThan(0);

    // Cycle revision view: diff -> current -> previous.
    act(() => dispatchSurfaceCommand({ kind: "cycle-rev-view" }, "sess-1"));
    act(() => dispatchSurfaceCommand({ kind: "cycle-rev-view" }, "sess-1"));
    expect(screen.getByText("Old draft")).toBeTruthy();

    // Copy reply DSL routes through hostActions.copyText.
    act(() => dispatchSurfaceCommand({ kind: "copy-reply" }, "sess-1"));
    expect(copyText).toHaveBeenCalledWith(expect.stringContaining('reply "v2"'));

    // Accept recommended command triggers onReply with recommended option.
    act(() => dispatchSurfaceCommand({ kind: "accept-recommended" }, "sess-1"));
    expect(onReply).toHaveBeenCalledWith(
      "v2",
      expect.objectContaining({ pick: ["a"] }),
      expect.stringContaining('pick "a"'),
    );

    // Shift+R directly inside the surface also accepts recommended.
    onReply.mockClear();
    const surface = screen.getByRole("region", { name: "Strategy" });
    fireEvent.keyDown(surface, { key: "R", shiftKey: true });
    expect(onReply).toHaveBeenCalledWith(
      "v2",
      expect.objectContaining({ pick: ["a"] }),
      expect.stringContaining('pick "a"'),
    );

    // On its changed key alone.
    for (const key of NEW_KEYS) {
      onReply.mockClear();
      bindKeys({ "question.recommended": key });
      pressKey("Shift+R", surface, { mac: false });
      expect(onReply).not.toHaveBeenCalled();
      pressKey(key, surface, { mac: false });
      expect(onReply).toHaveBeenCalledOnce();
    }
  });

  it("holds streaming preview in committing state across TOOL_CALL_END until OPEN or TOOL_CALL_RESULT", () => {
    const store = new SurfaceStore();
    store.applyChunk({
      type: "TOOL_CALL_START",
      toolCallId: "tc-commit",
      toolCallName: "mcp__kladler_ui__surface_open",
    });
    store.applyChunk({
      type: "TOOL_CALL_ARGS",
      toolCallId: "tc-commit",
      delta: '{"dsl":"surface \\"s-commit\\" title=\\"Plan\\" slot=stage { text \\"Draft',
    });

    const { rerender } = render(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
    expect(screen.getByText("Streaming surface preview…")).toBeTruthy();

    // TOOL_CALL_END arrives before the MCP handler emits moonvane.surface.open: preview must stay up!
    act(() => {
      store.applyChunk({
        type: "TOOL_CALL_END",
        toolCallId: "tc-commit",
        toolCallName: "mcp__kladler_ui__surface_open",
        input: { dsl: 'surface "s-commit" title="Plan" slot=stage { text "Final draft" }' },
      });
    });
    expect(store.getSnapshot().streaming?.committing).toBe(true);
    rerender(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
    expect(screen.getByText("Committing surface…")).toBeTruthy();
    expect(screen.getByText("Final draft")).toBeTruthy();

    // If the MCP call fails validation and never emits OPEN, TOOL_CALL_RESULT clears the preview cleanly.
    act(() => {
      store.applyChunk({ type: "TOOL_CALL_RESULT", toolCallId: "tc-commit", content: "Invalid surface DSL" });
    });
    expect(store.getSnapshot().streaming).toBeNull();
  });

  it("coalesces rapid TOOL_CALL_ARGS deltas when streamCoalesceMs > 0 and flushes immediately on TOOL_CALL_END", () => {
    vi.useFakeTimers();
    try {
      const store = new SurfaceStore({ streamCoalesceMs: 50 });
      const onChange = vi.fn();
      store.subscribe(onChange);

      store.applyChunk({ type: "TOOL_CALL_START", toolCallId: "tc-fast", toolCallName: "surface_open" });
      store.applyChunk({
        type: "TOOL_CALL_ARGS",
        toolCallId: "tc-fast",
        delta: '{"dsl":"surface \\"f1\\" title=\\"Fast\\" { text \\"A',
      });
      // First preview commits immediately (no initial delay).
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(store.getSnapshot().streaming?.dsl).toContain('text "A');

      // Rapid subsequent deltas coalesce into a single scheduled commit.
      store.applyChunk({ type: "TOOL_CALL_ARGS", toolCallId: "tc-fast", delta: "B" });
      store.applyChunk({ type: "TOOL_CALL_ARGS", toolCallId: "tc-fast", delta: "C" });
      expect(onChange).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(50);
      expect(onChange).toHaveBeenCalledTimes(2);
      expect(store.getSnapshot().streaming?.dsl).toContain('text "ABC');

      // Another delta followed by TOOL_CALL_END flushes synchronously without waiting for the timer.
      store.applyChunk({ type: "TOOL_CALL_ARGS", toolCallId: "tc-fast", delta: 'D\\" }"}' });
      expect(onChange).toHaveBeenCalledTimes(2);
      store.applyChunk({ type: "TOOL_CALL_END", toolCallId: "tc-fast", toolCallName: "surface_open" });
      expect(onChange).toHaveBeenCalledTimes(3);
      expect(store.getSnapshot().streaming?.committing).toBe(true);
      expect(store.getSnapshot().streaming?.dsl).toContain('text "ABCD"');
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows an Updating indicator while surface_patch streams and clears it on PATCH or RUN_FINISHED", () => {
    expect(extractStreamingPatchTarget('patch "ci-dash" {\n  data /done = 4')).toBe("ci-dash");

    const store = new SurfaceStore();
    const item = makeItem(`surface "ci-dash" title="CI" slot=stage wait=false { text "Running" }`);
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });

    render(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
    expect(screen.queryByText("Updating…")).toBeNull();

    act(() => {
      store.applyChunk({ type: "TOOL_CALL_START", toolCallId: "tp-1", toolCallName: "mcp__kladler_ui__surface_patch" });
      store.applyChunk({
        type: "TOOL_CALL_ARGS",
        toolCallId: "tp-1",
        delta: '{"dsl":"patch \\"ci-dash\\" {\\n  data /done = 3',
      });
    });
    expect(store.getSnapshot().patchingIds.has("ci-dash")).toBe(true);
    expect(screen.getByText("Updating…")).toBeTruthy();

    act(() => {
      store.applyChunk({
        type: "CUSTOM",
        name: SURFACE_EVENTS.PATCH,
        value: { id: "ci-dash", rev: 2, surface: item.surface, summary: item.summary, data: { done: 3 } },
        timestamp: 2,
      });
    });
    expect(store.getSnapshot().patchingIds.size).toBe(0);
    expect(screen.queryByText("Updating…")).toBeNull();

    // Dangling patch call also clears on RUN_FINISHED.
    act(() => {
      store.applyChunk({ type: "TOOL_CALL_START", toolCallId: "tp-2", toolCallName: "surface_patch" });
      store.applyChunk({
        type: "TOOL_CALL_END",
        toolCallId: "tp-2",
        toolCallName: "surface_patch",
        input: { dsl: 'patch "ci-dash" { data /done = 4 }' },
      });
    });
    expect(store.getSnapshot().patchingIds.has("ci-dash")).toBe(true);
    act(() => {
      store.applyChunk({ type: "RUN_FINISHED", runId: "r1" });
    });
    expect(store.getSnapshot().patchingIds.size).toBe(0);
  });

  it("stabilizes streaming SurfaceRenderer before root parses and preserves scroll across handoff", () => {
    // Before the first token arrives, streaming renders calm status instead of alert diagnostics.
    const { rerender } = render(<SurfaceRenderer dsl="   " streaming />);
    expect(screen.getByText("Claude is drawing this")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    // Once parsed, holds the last valid AST if a mid-token slice temporarily fails to produce a root.
    rerender(<SurfaceRenderer dsl='surface "s1" title="Live Plan" { text "Step one" }' streaming />);
    expect(screen.getByText("Step one")).toBeTruthy();
    rerender(<SurfaceRenderer dsl="   " streaming />);
    expect(screen.getByText("Step one")).toBeTruthy();
    cleanup();

    // Scroll position on parent stage pane is preserved across streaming -> committed handoff for the same surface id.
    const store = new SurfaceStore();
    store.applyChunk({ type: "TOOL_CALL_START", toolCallId: "ts-scroll", toolCallName: "surface_open" });
    store.applyChunk({
      type: "TOOL_CALL_ARGS",
      toolCallId: "ts-scroll",
      delta: '{"dsl":"surface \\"scroll-1\\" title=\\"Long\\" slot=stage { text \\"Body\\" }"}',
    });
    const { container } = render(
      <div className="kd-session-stage-pane">
        <SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />
      </div>,
    );
    const pane = container.firstElementChild as HTMLDivElement;
    pane.scrollTop = 180;
    fireEvent.scroll(pane);

    const committed = makeItem(`surface "scroll-1" title="Long" slot=stage wait=false { text "Final body" }`);
    act(() => {
      store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: committed, timestamp: 10 });
    });
    expect(pane.scrollTop).toBe(180);
  });

  it("auto-docks slot=pane alongside primary stage and supports pin, unpin and collapse", () => {
    const store = new SurfaceStore();
    const monitor = makeItem(
      `surface "ci-pane" title="CI Monitor" slot=pane wait=false { text "4 of 5 checks" }`,
      {},
      10,
    );
    const decision = makeItem(
      `surface "pick-1" title="Pick Cache" slot=stage wait=true { recommend "a" confidence=medium why="Fast" options { option "a" title="Redis" {} } }`,
      {},
      20,
    );
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: monitor, timestamp: 1 });
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: decision, timestamp: 2 });

    expect(store.getSnapshot().stage.map((s) => s.id)).toEqual(["pick-1"]);
    expect(store.getSnapshot().pinned.map((s) => s.id)).toEqual(["ci-pane"]);
    expect(store.getSnapshot().activeId).toBe("pick-1");

    render(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
    expect(screen.getByText("Pick Cache")).toBeTruthy();
    expect(screen.getByText("Pinned · CI Monitor")).toBeTruthy();
    expect(screen.getByText("4 of 5 checks")).toBeTruthy();

    // Collapse & expand the pinned dock without losing the primary decision surface.
    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    expect(screen.queryByText("4 of 5 checks")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand" }));
    expect(screen.getByText("4 of 5 checks")).toBeTruthy();

    // Unpin moves the pane surface back to primary stage tabs.
    fireEvent.click(screen.getByRole("button", { name: "Unpin" }));
    expect(store.getSnapshot().pinned).toHaveLength(0);
    expect(store.getSnapshot().stage.map((s) => s.id)).toEqual(["pick-1", "ci-pane"]);

    // Pin button re-docks the active stage surface.
    fireEvent.click(screen.getByRole("button", { name: "Pin" }));
    expect(store.getSnapshot().pinned.map((s) => s.id)).toEqual(["ci-pane"]);

    // Closing the last stage surface lets the pinned dock expand as the full stage.
    act(() => {
      store.applyChunk({
        type: "CUSTOM",
        name: SURFACE_EVENTS.CLOSE,
        value: { id: "pick-1", status: "sent", picks: ["a"] },
        timestamp: 3,
      });
    });
    expect(store.getSnapshot().stage).toHaveLength(0);
    expect(screen.queryByText("Pinned · CI Monitor")).toBeNull();
    expect(screen.getByText("4 of 5 checks")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Unpin" })).toBeTruthy();
  });

  it("switches between pinned surfaces, docked under the stage and alone on it", () => {
    const store = new SurfaceStore();
    const open = (id: string, slot: string, at: number) =>
      store.applyChunk({
        type: "CUSTOM",
        name: SURFACE_EVENTS.OPEN,
        value: makeItem(`surface "${id}" title="${id}" slot=${slot} wait=false { text "${id} body" }`, {}, at),
        timestamp: at,
      });
    open("Checks", "pane", 1);
    open("Logs", "pane", 2);
    open("Plan", "stage", 3);
    render(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
    const tabs = (list: string) =>
      within(screen.getByRole("tablist", { name: list }))
        .getAllByRole("tab")
        .map((t) => [t.textContent, t.getAttribute("aria-selected")]);
    const pinned = "Pinned surfaces";
    const go = (to: string) => fireEvent.click(screen.getByRole("tab", { name: to }));

    go("Checks");
    expect(tabs(pinned)).toEqual([
      ["Checks", "true"],
      ["Logs", "false"],
    ]);
    go("Logs");
    expect(tabs(pinned)).toEqual([
      ["Checks", "false"],
      ["Logs", "true"],
    ]);
    expect(screen.getByText("Pinned · Logs")).toBeTruthy();
    expect(screen.getByText("Logs body")).toBeTruthy();
    expect(screen.queryByText("Checks body")).toBeNull();
    // The one on the stage stays.
    expect(screen.getByText("Plan body")).toBeTruthy();

    // With the stage empty, the same tabs switch what fills it, and Unpin puts the shown one on the stage.
    act(() => {
      store.applyChunk({
        type: "CUSTOM",
        name: SURFACE_EVENTS.CLOSE,
        value: { id: "Plan", status: "sent" },
        timestamp: 4,
      });
    });
    expect(screen.queryByRole("tablist", { name: pinned })).toBeNull();
    go("Checks");
    expect(tabs("Open surfaces")).toEqual([
      ["Checks", "true"],
      ["Logs", "false"],
    ]);
    expect(screen.getByText("Checks body")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unpin" }));
    expect(store.getSnapshot().stage.map((s) => s.id)).toEqual(["Checks"]);
    expect(screen.getByText("Pinned · Logs")).toBeTruthy();
  });

  it("copies the shown surface's DSL with its data, and says when it couldn't", async () => {
    const store = new SurfaceStore();
    const item = makeItem(`surface "checks" wait=false { text $data.note }`, { note: "4 of 5" });
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });
    render(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fireEvent.click(screen.getByRole("button", { name: "Copy DSL" }));
    expect((await screen.findByRole("status")).textContent).toBe("Copied.");
    expect(writeText).toHaveBeenCalledWith(
      '# $data: {"note":"4 of 5"}\nsurface "checks" wait=false {\n  text $data.note\n}\n',
    );
    writeText.mockRejectedValueOnce(new Error("The clipboard is busy"));
    fireEvent.click(screen.getByRole("button", { name: "Copy DSL" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't copy the DSL: The clipboard is busy");
  });

  it("sends the surface with ⌘↵ in it, but not from the buttons after it", () => {
    const store = new SurfaceStore();
    const item = makeItem(`surface "checks" wait=true { text "Hi" }`);
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });
    const onReply = vi.fn();
    render(<SurfaceStage store={store} onReply={onReply} onAction={() => undefined} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Copy DSL" }), { key: "Enter", metaKey: true });
    expect(onReply).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByText("Hi"), { key: "Enter", metaKey: true });
    expect(onReply).toHaveBeenCalledOnce();
  });

  it("answers 1–9 and ⌘↵ on the shown stage surface when focus rests on main, but not from a sibling or quiet pane", () => {
    const store = new SurfaceStore();
    const item = makeItem(`surface "pick" title="Pick one" slot=stage wait=true {
      options {
        option "a" title="Alpha"
        option "b" title="Beta" recommended=true
      }
    }`);
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });
    const onReply = vi.fn();
    render(
      <div>
        <button type="button">Sidebar row</button>
        <main tabIndex={-1}>
          <textarea aria-label="Message" />
          <SurfaceStage store={store} sessionId="s1" onReply={onReply} onAction={() => undefined} />
        </main>
      </div>,
    );
    const main = screen.getByRole("main");
    // Sibling controls and text inputs do not trigger the surface's keys.
    fireEvent.keyDown(screen.getByRole("button", { name: "Sidebar row" }), { key: "1" });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Message" }), { key: "1" });
    expect(screen.getByRole("radio", { name: /Alpha/ })).toHaveProperty("checked", false);

    // Focus resting on <main> (as after ⌘1) lets 1–9 pick options and ⌘↵ send the reply.
    main.focus();
    fireEvent.keyDown(main, { key: "1" });
    expect(screen.getByRole("radio", { name: /Alpha/ })).toHaveProperty("checked", true);
    fireEvent.keyDown(main, { key: "Enter", metaKey: true });
    expect(onReply).toHaveBeenCalledOnce();
    expect(onReply.mock.calls[0]?.[1].pick).toEqual(["a"]);
  });

  it("ignores ancestor 1–9 and ⌘↵ while the stage is quiet or covered by another tab", () => {
    const store = new SurfaceStore();
    const item = makeItem(`surface "pick" title="Pick one" slot=stage wait=true {
      options {
        option "a" title="Alpha"
      }
    }`);
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });
    const onReply = vi.fn();
    const { rerender } = render(
      <main tabIndex={-1} data-quiet="">
        <SurfaceStage store={store} sessionId="s1" onReply={onReply} onAction={() => undefined} />
      </main>,
    );
    const main = screen.getByRole("main");
    fireEvent.keyDown(main, { key: "1" });
    fireEvent.keyDown(main, { key: "Enter", metaKey: true });
    expect(onReply).not.toHaveBeenCalled();

    rerender(
      <main tabIndex={-1}>
        <SurfaceStage store={store} sessionId="s1" away onReply={onReply} onAction={() => undefined} />
      </main>,
    );
    fireEvent.keyDown(main, { key: "1" });
    fireEvent.keyDown(main, { key: "Enter", metaKey: true });
    expect(onReply).not.toHaveBeenCalled();
  });

  it("saves the shown surface as a template from its sheet, in the session's folder", async () => {
    const store = new SurfaceStore();
    const item = makeItem(`surface "checks" wait=false { text "Hi" }`);
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });
    const saveTemplate = vi.fn(async (_cwd: string, _dsl: string, _as?: unknown) => ".moonvane/surfaces/checks.kdl");
    const stage = (cwd?: string) => (
      <SurfaceStage store={store} cwd={cwd} onReply={() => undefined} onAction={() => undefined} />
    );
    const { rerender } = renderInApp(stage(), { saveTemplate });
    expect(screen.queryByRole("button", { name: "Save as template" })).toBeNull();
    rerender(stage("/work/api"));
    fireEvent.click(screen.getByRole("button", { name: "Save as template" }));
    // Nothing is saved until the sheet is.
    expect(saveTemplate).not.toHaveBeenCalled();
    fireEvent.submit(screen.getByRole("textbox", { name: "Name" }));
    expect((await screen.findByRole("status")).textContent).toBe("Saved as .moonvane/surfaces/checks.kdl.");
    expect(saveTemplate).toHaveBeenCalledWith("/work/api", 'surface "checks" wait=false {\n  text "Hi"\n}\n', {
      name: "checks",
      when: null,
      shelf: "project",
    });
  });

  it("asks for one new session that shows the surface, fenced past any backticks in it", async () => {
    const store = new SurfaceStore();
    const item = makeItem('surface "s" wait=false { text "Run ```npm test``` for $data.n" }', { n: 2 });
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });
    let started = () => {};
    const onReopen = vi.fn((_message: string) => new Promise<void>((done) => (started = done)));
    render(<SurfaceStage store={store} onReopen={onReopen} onReply={() => undefined} onAction={() => undefined} />);
    const open = () => screen.getByRole("button", { name: "Open in a new session" });
    fireEvent.click(open());
    fireEvent.click(open());
    await act(async () => started());
    expect(onReopen).toHaveBeenCalledTimes(1);
    const message = onReopen.mock.calls[0]?.[0];
    expect(message).toContain("pass that along");
    expect(message).toMatch(/\n````kdl\n# \$data: \{"n":2\}\nsurface "s" [\s\S]*\n````$/);
  });

  it("says a surface is too large to open in a new session, and starts none", async () => {
    const store = new SurfaceStore();
    const item = makeItem('surface "s" wait=false { text "Big" }', { rows: "x".repeat(20_000) });
    store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 });
    const onReopen = vi.fn(async () => {});
    render(<SurfaceStage store={store} onReopen={onReopen} onReply={() => undefined} onAction={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Open in a new session" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/too large for one message\. Save it as a template/);
    expect(onReopen).not.toHaveBeenCalled();
  });

  describe("the divider between the primary surface and the expanded pinned dock", () => {
    function docked() {
      const store = new SurfaceStore();
      const monitor = makeItem(`surface "ci-pane" title="CI Monitor" slot=pane wait=false { text "4 of 5 checks" }`);
      const decision = makeItem(
        `surface "pick-1" title="Pick Cache" slot=stage wait=false { text "Redis or Memcached" }`,
      );
      store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: monitor, timestamp: 1 });
      store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: decision, timestamp: 2 });
      const view = render(<SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />);
      const stage = view.container.querySelector(".kd-stage") as HTMLElement;
      return { store, stage, split: () => stage.style.getPropertyValue("--kd-split") };
    }

    it("splits the stage only while the dock is expanded beside a primary surface", () => {
      const { store, stage } = docked();
      expect(screen.getByRole("separator", { name: /Resize pinned surface/ })).toBeTruthy();
      expect(stage.hasAttribute("data-split")).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
      expect(screen.queryByRole("separator")).toBeNull();
      expect(stage.hasAttribute("data-split")).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Expand" }));
      act(() => {
        store.applyChunk({
          type: "CUSTOM",
          name: SURFACE_EVENTS.CLOSE,
          value: { id: "pick-1", status: "sent", picks: [] },
          timestamp: 3,
        });
      });
      // The pinned surface takes the whole stage, so there is nothing to divide.
      expect(screen.queryByRole("separator")).toBeNull();
    });

    it("moves a twentieth with the up and down arrows, only those, and stays between 15% and 85%", () => {
      const { split } = docked();
      const divider = screen.getByRole("separator");
      expect(divider.getAttribute("aria-valuenow")).toBe("50");
      fireEvent.keyDown(divider, { key: "ArrowUp" });
      expect(divider.getAttribute("aria-valuenow")).toBe("45");
      expect(split()).toBe("0.45");
      fireEvent.keyDown(divider, { key: "ArrowDown" });
      fireEvent.keyDown(divider, { key: "ArrowDown" });
      expect(divider.getAttribute("aria-valuenow")).toBe("55");
      fireEvent.keyDown(divider, { key: "ArrowLeft" });
      expect(divider.getAttribute("aria-valuenow")).toBe("55");
      for (let i = 0; i < 20; i++) fireEvent.keyDown(divider, { key: "ArrowDown" });
      expect(divider.getAttribute("aria-valuenow")).toBe("85");
      for (let i = 0; i < 20; i++) fireEvent.keyDown(divider, { key: "ArrowUp" });
      expect(divider.getAttribute("aria-valuenow")).toBe("15");
    });

    it.each([
      ["the primary surface, while it scrolls on its own", true],
      ["the stage pane, while a narrow view scrolls the stage as one", false],
    ])("keeps the place across a streaming handoff in %s", (_where, primaryScrolls) => {
      const store = new SurfaceStore();
      const monitor = makeItem(`surface "ci-pane" title="CI Monitor" slot=pane wait=false { text "4 of 5 checks" }`);
      store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: monitor, timestamp: 1 });
      store.applyChunk({ type: "TOOL_CALL_START", toolCallId: "ts-dock", toolCallName: "surface_open" });
      store.applyChunk({
        type: "TOOL_CALL_ARGS",
        toolCallId: "ts-dock",
        delta: '{"dsl":"surface \\"scroll-2\\" title=\\"Long\\" slot=stage { text \\"Body\\" }"}',
      });
      // jsdom loads no CSS; this stands in for surface-stage.css's split, which a narrow view turns off.
      const css = document.createElement("style");
      css.textContent = ".kd-stage[data-split] > .kd-stage-primary { overflow-y: auto; }";
      if (primaryScrolls) document.head.append(css);
      onTestFinished(() => css.remove());
      const { container } = render(
        <div className="kd-session-stage-pane">
          <SurfaceStage store={store} onReply={() => undefined} onAction={() => undefined} />
        </div>,
      );
      expect(screen.getByRole("separator")).toBeTruthy();
      const pane = container.firstElementChild as HTMLDivElement;
      const primary = container.querySelector(".kd-stage-primary") as HTMLDivElement;
      const scroller = primaryScrolls ? primary : pane;
      scroller.scrollTop = 180;
      fireEvent.scroll(scroller);

      // A browser drops the scroll as the preview's content gives way to the committed surface; jsdom doesn't.
      const unsubscribe = store.subscribe(() => {
        scroller.scrollTop = 0;
      });
      const committed = makeItem(`surface "scroll-2" title="Long" slot=stage wait=false { text "Final body" }`);
      act(() => {
        store.applyChunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: committed, timestamp: 10 });
      });
      unsubscribe();
      expect(scroller.scrollTop).toBe(180);
    });

    it("follows a drag between the primary surface's top and the dock's foot, and keeps its size after collapse and in the next session", () => {
      const { stage, split } = docked();
      const primary = stage.querySelector(".kd-stage-primary") as HTMLElement;
      const dock = screen.getByRole("region", { name: "Pinned surface" });
      primary.getBoundingClientRect = () => ({ top: 100, bottom: 400 }) as DOMRect;
      dock.getBoundingClientRect = () => ({ top: 410, bottom: 700 }) as DOMRect;
      const divider = screen.getByRole("separator");
      divider.setPointerCapture = vi.fn();
      fireEvent.pointerDown(divider, { clientY: 400 });
      fireEvent.pointerMove(divider, { clientY: 280 });
      expect(split()).toBe("0.3");
      fireEvent.pointerMove(divider, { clientY: 340 });
      fireEvent.pointerUp(divider, { clientY: 340 });
      expect(split()).toBe("0.4");
      // Past the dock's foot it stops at 85%.
      fireEvent.pointerDown(divider, { clientY: 340 });
      fireEvent.pointerMove(divider, { clientY: 900 });
      fireEvent.pointerUp(divider, { clientY: 900 });
      fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
      fireEvent.click(screen.getByRole("button", { name: "Expand" }));
      expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("85");
      cleanup();
      const next = docked();
      expect(next.split()).toBe("0.85");
      fireEvent.doubleClick(screen.getByRole("separator"));
      expect(next.split()).toBe("0.5");
    });
  });

  it("shows Running <action> status during a live emit turn and clears it on PATCH, RUN_FINISHED, or error", () => {
    const sent: string[] = [];
    const socket: SessionSocket = {
      readyState: 1,
      send: (text) => sent.push(text),
      close: () => undefined,
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    };
    const client = new SessionClient(() => socket);
    client.open();
    socket.onopen?.();

    const item = makeItem(`
      surface "ci-live" title="CI Health" slot=stage wait=false {
        button label="Re-run failed" on-click=emit("rerun-failed")
      }
    `);
    client.handleInbound({
      type: "chunk",
      chunk: { type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item, timestamp: 1 },
    });

    render(
      <SurfaceStage
        store={client.surfaces}
        onReply={() => undefined}
        onAction={(id, action, payload, ui) => client.sendSurfaceAction(id, action, payload, ui)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Re-run failed" }));
    expect(screen.getByText("Running rerun-failed…")).toBeTruthy();
    // It is DESIGN.md's working Status pill, ring and all, announced as a status.
    const pill = screen.getByRole("status").querySelector('.kd-pill[data-state="working"]');
    expect(pill?.textContent).toBe("Running rerun-failed…");
    expect(pill?.querySelector("svg")).toBeTruthy();

    // Clears on PATCH.
    act(() => {
      client.handleInbound({
        type: "chunk",
        chunk: {
          type: "CUSTOM",
          name: SURFACE_EVENTS.PATCH,
          value: { id: "ci-live", rev: 2, surface: item.surface, summary: item.summary, data: {} },
          timestamp: 2,
        },
      });
    });
    expect(screen.queryByText("Running rerun-failed…")).toBeNull();

    // Also clears if the host replies with an error (e.g. stopped agent).
    act(() => {
      client.sendSurfaceAction("ci-live", "refresh");
    });
    expect(screen.getByText("Running refresh…")).toBeTruthy();
    act(() => {
      client.handleInbound({ type: "error", message: "Claude Code has stopped." });
    });
    expect(screen.queryByText("Running refresh…")).toBeNull();
  });

  it("reads surface-event and detached reply messages", () => {
    const eventText = 'surface-event "ci-dash" { action "rerun-failed" ui={"q":"auth"} }';
    expect(parseSurfaceChatMessage(eventText)).toEqual({
      kind: "action",
      surfaceId: "ci-dash",
      words: "rerun-failed",
    });

    const replyText = 'reply "rate-limit" {\n  pick "bucket"\n  note "Use 60 rpm"\n}';
    expect(parseSurfaceChatMessage(replyText)).toEqual({
      kind: "pick",
      surfaceId: "rate-limit",
      words: "bucket\nUse 60 rpm",
    });
    const pinned = 'reply "opt" {\n  pin @f "Tighter" x=10 y=20\n  pin @f "Bolder" x=30 y=20\n}';
    expect(parseSurfaceChatMessage(pinned)?.words).toBe("2 pins");
    expect(parseSurfaceChatMessage("Normal user prompt")).toBeNull();
  });

  it("supports arrow keys, Home/End, and roving tabIndex on stage and pinned tablists, and Ctrl↵ off macOS", () => {
    const store = new SurfaceStore();
    for (const [id, title] of [
      ["a", "First"],
      ["b", "Second"],
      ["c", "Third"],
    ]) {
      act(() =>
        store.applyChunk({
          type: "CUSTOM",
          name: SURFACE_EVENTS.OPEN,
          value: makeItem(`surface "${id}" title="${title}" slot=stage wait=true { text "${title}" }`),
          timestamp: 1,
        }),
      );
    }
    act(() => store.select("a"));
    render(<SurfaceStage store={store} onReply={vi.fn()} onAction={vi.fn()} />);

    const tabs = () => screen.getAllByRole("tab");
    expect(tabs().map((t) => t.getAttribute("tabindex"))).toEqual(["0", "-1", "-1"]);
    tabs()[0]?.focus();
    fireEvent.keyDown(tabs()[0] as HTMLElement, { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs()[1]);
    expect(tabs().map((t) => t.getAttribute("tabindex"))).toEqual(["-1", "0", "-1"]);
    fireEvent.keyDown(tabs()[1] as HTMLElement, { key: "End" });
    expect(document.activeElement).toBe(tabs()[2]);
    fireEvent.keyDown(tabs()[2] as HTMLElement, { key: "Home" });
    expect(document.activeElement).toBe(tabs()[0]);
    fireEvent.keyDown(tabs()[0] as HTMLElement, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(tabs()[2]);

    // jsdom isn't macOS, so SurfaceFooter's Send button shows Ctrl↵ instead of ⌘↵.
    expect(screen.getByRole("button", { name: /^Send/ }).textContent).toBe("SendCtrl↵");
  });
});
