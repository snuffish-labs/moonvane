import type { Page } from "playwright-core";

/** What holds a short label of ours. A surface's own tabs are Claude's words, at any length, so those may wrap. */
const LABELLED = '[role="tab"]:not(.kd-surf-tab), .kd-segment, .kd-tab, .kd-button, .kd-review-scope, .kd-kbd';
/** What a label must fit in: a button's height is fixed, and tabs that don't fit go to the strip's next row. */
const HOLDERS = '.kd-button, [role="tablist"], .kd-segmented, .kd-tab-strip';

/** The shown tabs, buttons and key chips with a label that takes a second line. */
const wrapped = (page: Page) =>
  page.$$eval(LABELLED, (all) =>
    all
      .filter((el) => {
        const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const text = document.createRange();
        while (words.nextNode()) {
          text.selectNodeContents(words.currentNode);
          if (new Set([...text.getClientRects()].map((r) => Math.round(r.top))).size > 1) return true;
        }
        return false;
      })
      .map((el) => `wraps: ${el.textContent}`),
  );

/** The shown buttons and tab strips whose content doesn't fit in them (issue 717). */
const spilled = (page: Page) =>
  page.$$eval(HOLDERS, (all) =>
    all
      .filter((e) => e.clientWidth > 0 && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1))
      .map((e) => `spills: ${e.textContent}`),
  );

/** Each label that doesn't stand on one line inside what holds it, by its text. */
export const brokenLabels = async (page: Page) => [...(await wrapped(page)), ...(await spilled(page))];
