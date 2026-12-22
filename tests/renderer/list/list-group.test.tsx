// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GroupedList, ListGroup, ListRow } from "../../../src/renderer/list/ListGroup.js";

afterEach(cleanup);

const list = (roomy: boolean) =>
  render(
    <GroupedList columns={[]} roomy={roomy}>
      <ListGroup title="Next" count={1} heads={null}>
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

describe("a row in a list in groups", () => {
  it.each([true, false])(
    "is named by its title and described by its number, also when that wraps with it (%s)",
    (roomy) => {
      list(roomy);
      const title = screen.getByRole("button", { name: "Mask card data", description: "#9162" });
      // A wrapped title takes its number along; one that is cut leaves it standing.
      expect(title.contains(screen.getByText("#9162"))).toBe(roomy);
    },
  );
});
