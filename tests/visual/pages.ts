import { type Browser, type BrowserContextOptions, chromium, type Page } from "playwright-core";

/** How many blank pages wait for a next test. Each is a process, and the kinds of page a file opens differ. */
const MOST_KEPT = 4;
/** What Playwright gives a page that asks for nothing else. */
const USUAL = {
  viewport: { width: 1280, height: 720 },
  timeout: 30_000,
  look: { colorScheme: "light", reducedMotion: "no-preference", forcedColors: "none", contrast: "no-preference" },
} as const;

type Options = Omit<BrowserContextOptions, "viewport"> & { viewport?: { width: number; height: number } };
/** A page no test has now, and what can't be changed about it once it is open. */
type Kept = { page: Page; fixed: string };

/**
 * The browser of a test file. A page a test closes stays open, blank and with nothing of that test in it, for the next
 * test that wants one of the same computer: a new page starts a process and compiles the app again, which was a third
 * of what the visual tests cost. A test that fails before it closes its page leaves it to no one.
 */
export async function launch(args: string[] = []): Promise<Browser> {
  const browser = await chromium.launch({
    args,
    ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
  });
  const openNew = browser.newPage.bind(browser);
  const kept: Kept[] = [];
  browser.newPage = async (options: Options = {}) => {
    const { viewport = USUAL.viewport, colorScheme, reducedMotion, ...rest } = options;
    const fixed = JSON.stringify(rest);
    const at = kept.findLastIndex((one) => one.fixed === fixed);
    const page = kept.splice(at, at < 0 ? 0 : 1)[0]?.page ?? (await keeps(await openNew(rest), fixed, kept));
    await page.setViewportSize(viewport);
    await page.emulateMedia({
      ...USUAL.look,
      ...(colorScheme && { colorScheme }),
      ...(reducedMotion && { reducedMotion }),
    });
    return page;
  };
  return browser;
}

/** Makes closing `page` keep it, unless the test did something to it that can't be undone. */
async function keeps(page: Page, fixed: string, kept: Kept[]): Promise<Page> {
  const context = page.context();
  const close = page.close.bind(page);
  const session = await context.newCDPSession(page);
  const scripts: { dispose: () => Promise<void> }[] = [];
  let isSpent = false;

  const addInitScript = page.addInitScript.bind(page) as (...given: unknown[]) => Promise<(typeof scripts)[number]>;
  page.addInitScript = (async (...given: unknown[]) => {
    const script = await addInitScript(...given);
    scripts.push(script);
    return script;
  }) as Page["addInitScript"];
  // A page's own clock stays in it, and so may what a test asks of the browser itself.
  const spends = <T extends unknown[], R>(does: (...given: T) => R) => {
    return (...given: T) => {
      isSpent = true;
      return does(...given);
    };
  };
  page.clock.install = spends(page.clock.install.bind(page.clock));
  page.clock.setFixedTime = spends(page.clock.setFixedTime.bind(page.clock));
  context.newCDPSession = spends(context.newCDPSession.bind(context));

  page.close = async () => {
    if (isSpent || page.isClosed()) return close();
    page.removeAllListeners();
    await page.unrouteAll();
    page.setDefaultTimeout(USUAL.timeout);
    for (const script of scripts.splice(0)) await script.dispose();
    const { origin } = new URL(page.url());
    // What the app keeps as it is left goes too, so its storage is emptied after.
    await page.goto("about:blank");
    if (origin !== "null") await session.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    // A drag that a test shot halfway ends, and the pointer is off the page, or it would point at what the next one shows.
    await page.mouse.up();
    await page.mouse.move(-1, -1);
    kept.push({ page, fixed });
    if (kept.length > MOST_KEPT) await kept.shift()?.page.context().close();
  };
  return page;
}
