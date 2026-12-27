import type { Page } from "playwright-core";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";

/** Gives the window the example bridge, and no frame in it: the Tour's example brings its own. */
export async function installAtTop(page: Page, data: BridgeData): Promise<void> {
  await page.addInitScript(`if (window === window.top) (${installBridge})(${JSON.stringify(data)});`);
}

/** For Chromium's `args`: the rule that keeps a frame from taking the keyboard, which the app's windows turn on. */
export const FOCUS_RULE = "--enable-blink-features=BlockingFocusWithoutUserActivation";
