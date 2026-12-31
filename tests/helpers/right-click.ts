import { fireEvent, screen, within } from "@testing-library/react";

/** Right-clicks `on` and gives back what its menu says and how to pick from it. */
export async function rightClick(on: Element, name: RegExp) {
  fireEvent.contextMenu(on);
  const menu = await screen.findByRole("menu", { name });
  const rows = within(menu).getAllByRole("menuitem");
  return {
    rows: rows.map((r) => r.textContent),
    pick: (label: RegExp) => fireEvent.click(within(menu).getByRole("menuitem", { name: label })),
  };
}
