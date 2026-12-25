// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GroupedList, ListGroup, ListRow } from "../../../src/renderer/list/ListGroup.js";

afterEach(cleanup);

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
