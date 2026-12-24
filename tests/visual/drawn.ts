import type { Page } from "playwright-core";

/** Resolves once the page has drawn what it was last told: a scroll or a resize is heard in one frame and shown in the next. */
export const drawn = (page: Page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
