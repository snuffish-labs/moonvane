// @vitest-environment jsdom
import { parseAndValidateSurface } from "@kladler/dsl";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SurfaceRenderer } from "../src/renderer/surface/SurfaceRenderer.js";

afterEach(cleanup);

const MOCKUP_DSL = `
surface "sidebar-header" title="Sidebar Header" slot=stage wait=true {
  recommend "b" confidence=medium why="Matches Review density." cost="Hides count until hover."
  state { filter="all", menuOpen=false }
  tokens { --density "1" }

  options layout=columns mixable=true {
    option "a" title="Two-row header" {
      frame kit=kladler width=360 {
        part "top" { bar { text id="a-title" "Two-row title" role=heading editable=true } }
        part "meta" { badge "3 active" tone=accent }
      }
    }
    option "b" title="Single compact bar" recommended=true {
      frame kit=kladler width=360 {
        part "top" {
          bar density=compact {
            text id="b-title" "Workspaces" role=heading editable=true
            tabs bind=$ui.filter items=["all", "waiting"]
            spacer
            button label="More" variant=ghost on-click=toggle($ui.menuOpen)
          }
        }
        part "meta" { badge "Compact meta" tone=ok }
        when "$ui.menuOpen" {
          popover {
            row title="New workspace" kbd="⌘N"
          }
        }
        when "$ui.filter == 'waiting'" {
          text "Filtered to waiting" role=muted
        }
      }
    }
  }
  matrix criteria=["Clarity"] scale=5
}
`;

describe("SurfaceRenderer", () => {
  it("runs local $ui prototype interactivity (tabs, toggle, when) without calling the agent", () => {
    const onAction = vi.fn();
    render(<SurfaceRenderer dsl={MOCKUP_DSL} onAction={onAction} />);

    expect(screen.queryByText("New workspace")).toBeNull();
    expect(screen.queryByText("Filtered to waiting")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByText("New workspace")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "waiting" }));
    expect(screen.getByText("Filtered to waiting")).toBeTruthy();
    expect(onAction).not.toHaveBeenCalled();
  });

  it("collects picks, mix-and-match preview, copy edits, node comments, tokens, scores, and serializes a reply", () => {
    const onReply = vi.fn();
    render(<SurfaceRenderer dsl={MOCKUP_DSL} onReply={onReply} />);

    // Pick option B via radio button.
    fireEvent.click(screen.getByRole("radio", { name: /Single compact bar/ }));

    // Mix part `meta` from option A and preview combined AST.
    fireEvent.change(screen.getByLabelText("Option for meta"), { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "Show combined" }));
    expect(screen.getByText("Combined preview")).toBeTruthy();
    expect(screen.getByText("3 active")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show options" }));

    // Edit copy inline in Edit mode.
    fireEvent.click(screen.getByRole("button", { name: "Edit copy" }));
    fireEvent.change(screen.getByLabelText("Edit b-title"), { target: { value: "Sessions" } });

    // Attach a @node-id comment in Comment mode.
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    fireEvent.click(screen.getByRole("button", { name: "Comment on b-title" }));
    fireEvent.change(screen.getByLabelText("Comment note for b-title"), { target: { value: "Keep it short" } });

    // Override a design token.
    fireEvent.click(screen.getByRole("button", { name: "Tokens" }));
    fireEvent.change(screen.getByLabelText("Token --density"), { target: { value: "0.75" } });

    // Score option B on Clarity and add a footer note.
    fireEvent.change(screen.getByLabelText("Score Single compact bar on Clarity"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Note to Claude"), { target: { value: "Looks great" } });

    fireEvent.click(screen.getByRole("button", { name: /Send/ }));

    expect(onReply).toHaveBeenCalledTimes(1);
    const [reply, dslText] = onReply.mock.calls[0]!;
    expect(reply).toEqual({
      surfaceId: "sidebar-header",
      pick: ["b"],
      mix: { meta: "a" },
      scores: { b: { Clarity: 5 } },
      edits: [{ target: "b-title", before: "Workspaces", after: "Sessions" }],
      comments: [{ target: "b-title", note: "Keep it short" }],
      tokens: { "--density": "0.75" },
      note: "Looks great",
    });
    expect(dslText).toContain('reply "sidebar-header" {');
    expect(dslText).toContain('edit @b-title "Workspaces" -> "Sessions"');
    expect(dslText).toContain('comment @b-title "Keep it short"');
  });

  it("supports number keys 1-9 to pick and Accept recommended shortcut", () => {
    const onReply = vi.fn();
    render(<SurfaceRenderer dsl={MOCKUP_DSL} onReply={onReply} />);

    const region = screen.getByRole("region", { name: "Sidebar Header" });
    fireEvent.keyDown(region, { key: "1" });
    expect((screen.getByRole("radio", { name: /Two-row header/ }) as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Accept recommended/ }));
    expect(onReply).toHaveBeenCalledTimes(1);
    expect(onReply.mock.calls[0]![0]).toMatchObject({ surfaceId: "sidebar-header", pick: ["b"] });
  });

  it("renders live $data updates and dispatches emit and host actions", () => {
    const onAction = vi.fn();
    const onHostAction = vi.fn();
    const liveDsl = `
      surface "live-board" title="Live Board" slot=stage wait=false {
        progress value=$data.step max=$data.total label="Build"
        list {
          row id="r1" title="Inspect test" on-click=emit("inspect", "r1")
        }
        button label="Open file" on-click=open-file("src/main.ts:10")
      }
    `;

    const { rerender } = render(
      <SurfaceRenderer dsl={liveDsl} data={{ step: 1, total: 4 }} onAction={onAction} onHostAction={onHostAction} />,
    );
    expect(screen.getByText("1/4")).toBeTruthy();

    rerender(
      <SurfaceRenderer dsl={liveDsl} data={{ step: 3, total: 4 }} onAction={onAction} onHostAction={onHostAction} />,
    );
    expect(screen.getByText("3/4")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Inspect test" }));
    expect(onAction).toHaveBeenCalledWith("inspect", "r1", {});

    fireEvent.click(screen.getByRole("button", { name: "Open file" }));
    expect(onHostAction).toHaveBeenCalledWith("open-file", ["src/main.ts:10"]);
  });

  it("renders incomplete DSL progressively in streaming mode without crashing", () => {
    const partial = 'surface "stream-demo" title="Streaming" {\n  vstack {\n    text "Arriving now';
    render(<SurfaceRenderer dsl={partial} streaming />);
    expect(screen.getByText("Streaming")).toBeTruthy();
    expect(screen.getByText("Arriving now")).toBeTruthy();
    expect(screen.getByText("streaming")).toBeTruthy();
  });

  it("highlights added and changed nodes when diffing against a previous surface version", () => {
    const v1 = parseAndValidateSurface('surface "s" title="S" { text id="t1" "Old" }').surface!;
    const v2 = parseAndValidateSurface('surface "s" title="S" { text id="t1" "New"\n text id="t2" "Added" }').surface!;

    const { container } = render(<SurfaceRenderer surface={v2} previousSurface={v1} />);
    fireEvent.click(screen.getByRole("button", { name: "Diff" }));
    expect(container.querySelector('[data-node-id="t1"]')?.getAttribute("data-diff")).toBe("changed");
    expect(container.querySelector('[data-node-id="t2"]')?.getAttribute("data-diff")).toBe("added");
  });

  it("hides reply actions and edit/comment controls in readOnly replay mode", () => {
    const onReply = vi.fn();
    render(<SurfaceRenderer dsl={MOCKUP_DSL} onReply={onReply} readOnly />);

    expect(screen.getByText("Sidebar Header")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Send/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Accept recommended/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Comment/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Edit copy/i })).toBeNull();
  });
});
