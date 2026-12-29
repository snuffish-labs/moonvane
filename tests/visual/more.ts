import type { Page } from "playwright-core";

/** Picks an item of More, the menu at the sidebar's foot. */
export async function pickMore(page: Page, name: "History" | "Performance" | "Tour" | "Settings"): Promise<void> {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
}
