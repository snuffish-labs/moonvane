import type { Locator } from "playwright-core";

/**
 * What is wrong with the tabs in a view's head: each has no edge and no fill, and only the picked one has a line, which
 * sits on the head's bottom edge.
 */
export const notUnderlined = (head: Locator) =>
  head.evaluate((h) => {
    const none = "rgba(0, 0, 0, 0)";
    const wrong: string[] = [];
    const strip = h.querySelector(".kd-tab-strip");
    const tabs = [...h.querySelectorAll(".kd-tab")];
    if (!strip || tabs.length < 2) return ["no tabs"];
    if (getComputedStyle(strip).borderTopWidth !== "0px") wrong.push("an edge around the tabs");
    const edge = h.getBoundingClientRect().bottom - Number.parseFloat(getComputedStyle(h).borderBottomWidth);
    const lined = tabs.filter((tab) => {
      const { backgroundColor, borderTopWidth, borderLeftWidth, borderBottomColor } = getComputedStyle(tab);
      if (backgroundColor !== none) wrong.push(`a fill: ${tab.textContent}`);
      if (borderTopWidth !== "0px" || borderLeftWidth !== "0px") wrong.push(`an edge: ${tab.textContent}`);
      if (Math.abs(tab.getBoundingClientRect().bottom - edge) > 0.5) wrong.push(`off the edge: ${tab.textContent}`);
      return borderBottomColor !== none;
    });
    const picked = tabs.filter((tab) => tab.matches('[aria-selected="true"], :has([data-checked])'));
    if (picked.length !== 1 || lined.length !== 1 || lined[0] !== picked[0])
      wrong.push("the line isn't the picked tab's");
    return wrong;
  });
