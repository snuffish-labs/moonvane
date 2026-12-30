import { basename, resolve } from "node:path";
import type { Page } from "playwright-core";
import { drawDirections } from "./draw-directions.js";

/** The board's render and the build's shot side by side, labelled, drawn by the browser so it needs no image tool. */
export async function sideBySide(
  page: Page,
  title: string,
  board: Buffer,
  build: Buffer,
  path: string,
  width = 1440,
  height = 900,
) {
  const { DRAW_BOARD: drawn, DRAW_FILE: file, DRAW_OUT: out } = process.env;
  if (drawn && file && out) {
    // `npm run draw`: the board's view is open here, whichever test opened it.
    if ([`${drawn}.png`, `${drawn}-mocha.png`].includes(basename(path))) {
      if (page.url() === "about:blank")
        throw new Error(`${drawn}'s test gives the side-by-side a page without the app`);
      await drawDirections(page, resolve(file), resolve(out));
    }
    return;
  }
  // Nobody looks at a merge queue run's pictures, and drawing one takes about a sixth of its test.
  if (process.env.GITHUB_EVENT_NAME === "merge_group") return;
  const img = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;
  await page.setViewportSize({ width: 2 * width + 24, height: height + 56 });
  await page.setContent(`<body style="margin:0;background:#333;color:#fff;font:600 24px system-ui">
    <div style="display:flex;gap:24px">
      <figure style="margin:0"><figcaption style="padding:12px">MOCKUP · ${title}</figcaption>
        <img src="${img(board)}" width="${width}" height="${height}"></figure>
      <figure style="margin:0"><figcaption style="padding:12px">BUILD · ${title}</figcaption>
        <img src="${img(build)}" width="${width}" height="${height}"></figure>
    </div></body>`);
  await page.screenshot({ path });
}
