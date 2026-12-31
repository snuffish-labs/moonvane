import type { Page } from "playwright-core";

/**
 * Leaves only what `selector` finds, and what holds it, on the gallery's page, and puts back what an earlier call took
 * out. axe and a screenshot read the whole page, and the gallery has over a hundred times one surface's elements. What
 * is taken out is kept whole, since React still updates what is in it.
 */
export async function keepOnly(page: Page, selector: string): Promise<void> {
  await page.evaluate((wanted) => {
    const held = window as unknown as { takenFrom?: Map<Element, Element[]> };
    for (const [parent, children] of held.takenFrom ?? []) parent.replaceChildren(...children);
    const takenFrom = new Map<Element, Element[]>();
    held.takenFrom = takenFrom;
    const kept = [...document.querySelectorAll(wanted)];
    if (kept.length === 0) throw new Error(`the gallery has no ${wanted}`);
    const trim = (parent: Element) => {
      const children = [...parent.children];
      const staying = children.filter((child) => kept.some((el) => child.contains(el)));
      takenFrom.set(parent, children);
      parent.replaceChildren(...staying);
      for (const child of staying) if (!kept.includes(child)) trim(child);
    };
    const gallery = document.querySelector(".gallery");
    if (!gallery) throw new Error("the page is not the gallery");
    trim(gallery);
  }, selector);
}
