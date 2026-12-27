// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GroupedList, ListGroup, ListRow } from "../../../src/renderer/list/ListGroup.js";
import { useRestFocus } from "../../../src/renderer/list/rest-focus.js";

afterEach(cleanup);

function PanelHarness({ onRest }: { onRest: () => void }) {
  const onMouseDown = useRestFocus(onRest);
  return (
    <div>
      <section aria-label="Panel" onMouseDown={onMouseDown}>
        <p>Body text</p>
        <div className="kd-write">
          <textarea aria-label="Reply" />
        </div>
      </section>
      <div role="dialog" aria-label="Sheet">
        <button type="button">Inside sheet</button>
      </div>
    </div>
  );
}

describe("a row in a list in groups", () => {
  it("is named by its title and described by its number", () => {
    render(
      <GroupedList columns={[]}>
        <ListGroup title="Next" count={1}>
          <ListRow
            icon={null}
            title="Mask card data"
            number="#9162"
            picked
            onFocus={() => undefined}
            onOpen={() => undefined}
            columns={[]}
            cells={[]}
          />
        </ListGroup>
      </GroupedList>,
    );
    expect(screen.getByRole("button", { name: "Mask card data", description: "#9162" })).toBeTruthy();
  });

  it("glues the count to the last word of a group heading so it cannot wrap alone", () => {
    render(
      <GroupedList columns={[]}>
        <ListGroup title="Waiting for others" count={2}>
          <li />
        </ListGroup>
        <ListGroup title="Next" count={1} onFold={() => undefined}>
          <li />
        </ListGroup>
      </GroupedList>,
    );
    const first = screen.getByRole("heading", { name: "Waiting for others, 2" });
    expect(first.querySelector(".kd-list-tail")?.textContent).toBe("others, 2");
    const foldable = screen.getByRole("button", { name: "Next, 1" });
    expect(foldable.querySelector(".kd-list-tail")?.textContent).toBe("Next, 1");
  });

  it("answers a click on a cell's tooltip as one on its title, with the focus on the title", () => {
    const onOpen = vi.fn();
    const onPick = vi.fn();
    const columns = [{ name: "Who", width: "64px" }];
    const row = (pick?: () => void) => (
      <ListRow
        {...{ icon: null, title: "Mask card data", number: "#9162", picked: true, columns, onOpen, onPick: pick }}
        onFocus={() => undefined}
        cells={[
          <span key="who" title="Sam Nord">
            SN
          </span>,
        ]}
      />
    );
    const { rerender } = render(row(onPick));
    fireEvent.click(screen.getByTitle("Sam Nord"), { detail: 1 });
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Mask card data" }));
    fireEvent.doubleClick(screen.getByTitle("Sam Nord"));
    expect(onOpen).toHaveBeenCalledTimes(1);
    rerender(row());
    fireEvent.click(screen.getByTitle("Sam Nord"), { detail: 1 });
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onPick).toHaveBeenCalledTimes(1);
  });
});

describe("useRestFocus", () => {
  it("restores focus on mouseup, skips .kd-write and dialogs, and clears on dragend", () => {
    const onRest = vi.fn();
    render(<PanelHarness onRest={onRest} />);

    fireEvent.mouseDown(screen.getByText("Body text"));
    fireEvent.mouseUp(document.body);
    expect(onRest).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(screen.getByRole("textbox", { name: "Reply" }));
    fireEvent.mouseUp(document.body);
    expect(onRest).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(screen.getByRole("button", { name: "Inside sheet" }));
    fireEvent.mouseUp(document.body);
    expect(onRest).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(screen.getByText("Body text"));
    fireEvent.dragEnd(window);
    fireEvent.mouseUp(document.body);
    expect(onRest).toHaveBeenCalledTimes(1);
  });
});
