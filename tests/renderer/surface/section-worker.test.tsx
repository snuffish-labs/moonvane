// @vitest-environment jsdom
import type { SubagentInfo } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type SurfaceWorkers, SurfaceWorkersContext } from "../../../src/renderer/surface/SectionWorker.js";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

afterEach(cleanup);

const DSL = `
surface "mig" title="Migration" wait=true {
  card id="api" title="API" owner="api" { text "Routes" }
  part "web" owner="web" { text "Pages" }
  card id="docs" title="Docs" owner="docs" { text "Later" }
}`;

const agent = (over: Partial<SubagentInfo>): SubagentInfo => ({
  id: "t1",
  toolUseId: null,
  parentId: null,
  description: "",
  agentType: null,
  prompt: null,
  status: "running",
  background: true,
  startedAt: 0,
  endedAt: null,
  tokens: null,
  toolUses: 0,
  summary: null,
  result: null,
  steps: [],
  droppedSteps: 0,
  ...over,
});

function show(workers: Partial<SurfaceWorkers>, props: { readOnly?: boolean } = {}) {
  const value = { list: [], stop: vi.fn(), note: vi.fn(), ...workers };
  const onReply = vi.fn();
  render(
    <SurfaceWorkersContext.Provider value={value}>
      <SurfaceRenderer dsl={DSL} onReply={onReply} {...props} />
    </SurfaceWorkersContext.Provider>,
  );
  return { ...value, onReply };
}

const button = (name: string) => screen.queryByRole("button", { name });

describe("the worker line of a section", () => {
  it("says how each section's subagent does, by its newest with that name, and stops a running one", () => {
    const { stop } = show({
      list: [
        agent({ id: "t0", name: "api", status: "failed" }),
        agent({ id: "t1", name: "api" }),
        agent({ id: "t2", name: "web", status: "stopped" }),
      ],
    });
    expect(screen.getByText("api · Running")).toBeTruthy();
    expect(screen.getByText("web · Stopped")).toBeTruthy();
    expect(screen.getByText("docs")).toBeTruthy();
    expect(button("Stop web")).toBeNull();
    expect(button("Note about docs")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop api" }));
    expect(stop).toHaveBeenCalledWith("t1");
  });

  it("sends a note about the worker with ⌘↵, without sending the surface's reply", () => {
    const { note, onReply } = show({ list: [agent({ name: "api" })] });
    fireEvent.click(screen.getByRole("button", { name: "Note about api" }));
    const box = screen.getByRole("textbox", { name: "Note to Claude about api" });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(note).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "Skip the admin routes" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(note).toHaveBeenCalledWith("t1", "Skip the admin routes", []);
    expect(onReply).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Note to Claude about api" })).toBeNull();
  });

  it("keeps a note being written while the connection is away, and can't send it until it is back", () => {
    const note = vi.fn();
    const view = (stop: SurfaceWorkers["stop"]) => (
      <SurfaceWorkersContext.Provider value={{ list: [agent({ name: "api" })], stop, note }}>
        <SurfaceRenderer dsl={DSL} />
      </SurfaceWorkersContext.Provider>
    );
    const { rerender } = render(view(vi.fn()));
    fireEvent.click(screen.getByRole("button", { name: "Note about api" }));
    const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note to Claude about api" });
    fireEvent.change(box(), { target: { value: "Half a thou" } });
    rerender(view(undefined));
    fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    expect(note).not.toHaveBeenCalled();
    rerender(view(vi.fn()));
    expect(box().value).toBe("Half a thou");
  });

  it("only names and describes the worker where the surface is read-only or the session has ended", () => {
    const list = [agent({ name: "api" })];
    show({ list }, { readOnly: true });
    expect(screen.getByText("api · Running")).toBeTruthy();
    expect(button("Stop api")).toBeNull();
    cleanup();
    show({ list, stop: undefined });
    expect(button("Stop api")).toBeNull();
    expect(button("Note about api")).toBeNull();
  });
});
