// @vitest-environment jsdom
import { extractSurfaceSummary, parseAndValidateSurface } from "@kladler/dsl";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchHostAction } from "../src/renderer/session/host-actions.js";
import { SessionView } from "../src/renderer/session/SessionView.js";
import { InlineSurfaceList, SurfaceStage } from "../src/renderer/session/SurfaceStage.js";
import { SessionClient, type SessionSocket } from "../src/renderer/session/session-client.js";
import { extractPartialDslArg, SURFACE_EVENTS, SurfaceStore } from "../src/renderer/session/surface-store.js";

afterEach(cleanup);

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

describe("extractPartialDslArg", () => {
  it("incrementally decodes partial JSON dsl strings with escapes", () => {
    expect(extractPartialDslArg('{"wait":true')).toBeNull();
    expect(extractPartialDslArg('{"dsl":"surface \\"s1\\" title=\\"Hello\\" {\\n  text \\"Hi')).toBe(
      'surface "s1" title="Hello" {\n  text "Hi',
    );
    expect(extractPartialDslArg('{"dsl":"surface \\"s1\\" { text \\"Done\\" }","wait":true}')).toBe(
      'surface "s1" { text "Done" }',
    );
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

describe("dispatchHostAction", () => {
  it("routes open-file, open-review, and copy safely and reports invalid arguments", () => {
    const openFile = vi.fn();
    const review = vi.fn();
    const copyText = vi.fn();
    const onError = vi.fn();
    const handlers = { onOpenFile: openFile, onReview: review, copyText, onError };

    dispatchHostAction("open-file", ["src/app.ts", 42], handlers);
    expect(openFile).toHaveBeenCalledWith("src/app.ts", 42);

    dispatchHostAction("open-review", [], handlers);
    expect(review).toHaveBeenCalledTimes(1);

    dispatchHostAction("copy", ["git status"], handlers);
    expect(copyText).toHaveBeenCalledWith("git status");

    dispatchHostAction("open-file", [""], handlers);
    expect(onError).toHaveBeenCalledWith("open-file requires a file path");
  });
});

describe("SurfaceStage, InlineSurfaceList, and SessionView", () => {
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

    fireEvent.click(screen.getByRole("button", { name: /Accept recommended/i }));
    expect(onReply).toHaveBeenCalledTimes(1);
    expect(onReply.mock.calls[0]?.[0]).toBe("s1");
    expect(onReply.mock.calls[0]?.[2]).toContain('pick "top"');
  });

  it("renders inline surfaces inside SessionView and sends surface-reply over SessionClient", () => {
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
      surface "inline-check" title="Quick Check" slot=inline wait=false {
        button label="Run tests" on-click=emit("run-tests", "unit")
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
        onReview={() => undefined}
        onOpenHandoff={() => undefined}
        askPhase={async () => ""}
        watchPhases={() => () => undefined}
        onWriteHandoff={() => undefined}
        onItsOwn={false}
        onStop={() => undefined}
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
  });

  it("renders nothing for InlineSurfaceList when no inline surfaces exist", () => {
    const store = new SurfaceStore();
    const { container } = render(
      <InlineSurfaceList store={store} onReply={() => undefined} onAction={() => undefined} />,
    );
    expect(container.innerHTML).toBe("");
  });
});
