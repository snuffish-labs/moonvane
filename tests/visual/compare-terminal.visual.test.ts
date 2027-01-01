import axe from "axe-core";
import { expect, it } from "vitest";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { cartHello } from "../../src/renderer/example/cart.js";
import { type ExampleShell, shell, twoShells } from "../../src/renderer/example/shell-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { type Board, browser, builtWindow, url, writesBesideBoards } from "./compare-boards.js";
import { windowReady } from "./window-ready.js";

/** The terminals under a session's conversation, beside their boards, part of `npm run compare`. */
builtWindow(4515);

const now = Date.now();
const sessions: SessionInfo[] = [
  { title: "Cart total rounding", cwd: "/Users/me/work/shop-web" },
  { title: "Search filters", cwd: "/Users/me/work/shop-web" },
].map((s, i) => ({ ...s, id: String(i + 1), state: "running", startedAt: now - 3_600_000 }));

const data = (its: ExampleShell): BridgeData => ({
  ...{ past: [], sessions, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  ...{ shell: its, said: { "1": [cartHello(now, false)] } },
});
const board = (name: string, its: ExampleShell, words: string): Board => ({
  ...{ board: name, keys: ["Meta+1"], data: data(its) },
  open: async (p) => {
    await p.getByRole("textbox", { name: "Message Claude" }).waitFor();
    await p.keyboard.press("Meta+Shift+t");
    await p.getByRole("region", { name: "Terminal", exact: true }).getByText(words).first().waitFor();
  },
});

writesBesideBoards([
  board("TE-terminal", twoShells(), "Stage this hunk"),
  board(
    "TE-ended",
    shell({ open: [{ doing: null, text: "", ended: "/bin/zsh ended with exit code 1." }] }),
    "ended with exit code 1",
  ),
]);

it.each(["dark", "light"] as const)("reads well and has a name for each part, in %s", async (colorScheme) => {
  const page = await browser.newPage({ colorScheme, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });
  await page.addInitScript(installBridge, withEntries(data(twoShells())));
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+1");
  await board("", twoShells(), "Stage this hunk").open(page);
  await page.addScriptTag({ content: axe.source });
  const { violations } = (await page.evaluate("axe.run('.kd-terminals')")) as axe.AxeResults;
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  await page.close();
});

it("opens and folds with the key you changed it to, also from inside", async () => {
  const page = await browser.newPage();
  await page.addInitScript(installBridge, withEntries(data(shell())));
  await page.addInitScript(() => {
    let keys: typeof window.moonvaneKeys;
    Object.defineProperty(window, "moonvaneKeys", {
      get: () => keys,
      set: (usual: typeof keys) => {
        keys = { ...usual, "session.shell": "F6" };
      },
    });
  });
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Control+1");
  await page.getByRole("textbox", { name: "Message Claude" }).waitFor();
  await page.keyboard.press("F6");
  await expect.poll(() => page.evaluate("document.activeElement.closest('.kd-terminal') !== null")).toBe(true);
  await page.keyboard.press("F6");
  await page.locator(".kd-terminal").waitFor({ state: "detached" });
  await page.close();
});

it("focuses a new terminal even when start resolves before the list update arrives", async () => {
  const page = await browser.newPage();
  await page.addInitScript(
    installBridge,
    withEntries(data(shell({ open: [{ doing: "sleep 62", text: "first\r\n" }] }))),
  );
  await page.addInitScript(() => {
    const wait = () => {
      if (!window.moonvane?.terminal) {
        setTimeout(wait, 0);
        return;
      }
      const { terminal } = window.moonvane;
      const realList = terminal.list.bind(terminal);
      let delayed = false;
      terminal.list = (session, onList) =>
        realList(session, (now) => {
          if (delayed && now.length > 1) {
            delayed = false;
            setTimeout(() => onList(now), 60);
            return;
          }
          onList(now);
        });
      const realStart = terminal.start.bind(terminal);
      terminal.start = (session, size) => {
        delayed = true;
        return realStart(session, size);
      };
    };
    wait();
  });
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Control+1");
  await page.getByRole("textbox", { name: "Message Claude" }).waitFor();
  await page.keyboard.press("Control+Shift+T");
  const terminal = page.getByRole("region", { name: "Terminal", exact: true });
  await terminal.getByRole("tab", { name: "sleep 62" }).waitFor();
  await terminal.getByRole("button", { name: "New terminal" }).click();
  await terminal.getByRole("tab", { name: "Terminal 2", selected: true }).waitFor();
  await expect.poll(() => page.evaluate("document.activeElement?.getAttribute('aria-label')")).toBe("Terminal 2");
  await page.close();
});
