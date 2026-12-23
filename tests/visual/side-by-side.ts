import type { Page } from "playwright-core";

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
