// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LISTING = "src/\n  main/\n    main.ts   entry\n\n  ui/";
const treesOf = (container: HTMLElement) => container.querySelectorAll(".kd-surf-code > ul");

it("draws a plain block's folder listing as nested lists, and any other block as code", () => {
  const { container } = render(
    <SurfaceRenderer
      data={{ listing: LISTING }}
      dsl={`surface "t" title="T" wait=false {
        code value=$data.listing
        code lang=text value=$data.listing
        code lang=yaml value=$data.listing
        code file="tree.txt" value=$data.listing
        diff value=$data.listing
        code "src/ is a folder"
      }`}
    />,
  );
  expect(treesOf(container)).toHaveLength(2);
  expect(container.querySelectorAll("pre")).toHaveLength(4);
  const root = screen.getAllByRole("list", { name: "Folders and files" })[0] as HTMLElement;
  const main = within(root).getByText("main/").closest("li") as HTMLElement;
  expect(within(main).getByRole("list").textContent).toBe("main.tsentry");
  expect(screen.queryByRole("tree")).toBeNull();
});

it("copies the text as it was written, and has no tools in a mockup", async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  const { container } = render(
    <SurfaceRenderer
      data={{ listing: LISTING }}
      dsl={`surface "t" title="T" wait=false {
        code value=$data.listing
        frame {
          code value=$data.listing
        }
      }`}
    />,
  );
  expect(treesOf(container)).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  expect(await screen.findByText("Copied.")).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith(LISTING);
});

it("takes comments on its lines by their place in the body, also with lines=false", () => {
  const onReply = vi.fn();
  const { container } = render(
    <SurfaceRenderer
      data={{ listing: LISTING }}
      dsl={`surface "t" title="T" wait=true {
        code id="plan" lines=false value=$data.listing
      }`}
      onReply={onReply}
    />,
  );
  expect(screen.queryByRole("button", { name: /on line/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Comment/ }));
  // Line 4 is blank, so it has no row.
  expect(screen.getAllByRole("button", { name: /on line/ }).map((b) => b.textContent)).toEqual(["1", "2", "3", "5"]);
  fireEvent.click(screen.getByRole("button", { name: "Comment on line 3" }));
  fireEvent.click(screen.getByRole("button", { name: "Comment on line 5" }), { shiftKey: true });
  fireEvent.change(screen.getByLabelText("Comment note for plan:3-5"), { target: { value: "Swap these" } });
  const commented = [...container.querySelectorAll("[data-commented]")].map((row) => row.textContent);
  expect(commented).toEqual(["●main.tsentry", "●ui/"]);
  fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
  expect(onReply.mock.calls[0]?.[1]).toContain('comment @plan:3-5 "Swap these"');
});

it("stays a tree while its last line is still being written", () => {
  // A name with a space in it is no name, until the two spaces that start a note are there.
  const written = 'surface "t" title="T" wait=false {\n  code """\nsrc/\n  main/\n    main.ts\n  ui/ the';
  const { container, rerender } = render(<SurfaceRenderer streaming dsl={written} />);
  expect(treesOf(container)).toHaveLength(1);
  expect(container.textContent).toContain("main.ts");
  rerender(<SurfaceRenderer dsl={`${written}\n"""\n}`} />);
  expect(treesOf(container)).toHaveLength(0);
});

it("says what moves, comes and goes in a listing Claude calls a tree, and counts it", async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  const listing = "  src/\n>   main.ts   entry\n+   app/\n>     quit.ts\n-   old.ts";
  const { container } = render(
    <SurfaceRenderer
      data={{ listing, prose: "What moves: all of it" }}
      dsl={`surface "t" title="T" wait=false {
        code lang=tree value=$data.listing
        code lang=tree value=$data.prose
      }`}
    />,
  );
  expect(container.querySelector(".kd-surf-tree-marks")?.textContent).toBe("2 moved1 new1 removed");
  const rows = [...container.querySelectorAll(".kd-surf-tree-row")].map((row) => row.textContent);
  expect(rows).toEqual(["src/", "main.tsMovedentry", "app/New", "quit.tsMoved", "old.tsRemoved"]);
  expect(container.querySelectorAll("pre")).toHaveLength(1);
  fireEvent.click(screen.getAllByRole("button", { name: "Copy" })[0] as HTMLElement);
  expect(await screen.findByText("Copied.")).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith(listing);
});
