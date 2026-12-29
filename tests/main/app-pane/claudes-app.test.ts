import { EventEmitter } from "node:events";
import type { Session, WebContentsView } from "electron";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppPages } from "../../../src/main/app-pane/app-pages.js";
import { AppServers } from "../../../src/main/app-pane/app-servers.js";
import { ClaudesApp } from "../../../src/main/app-pane/claudes-app.js";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
afterEach(() => vi.useRealTimers());

const BUTTON = {
  nodeId: "2",
  ignored: false,
  role: { value: "button" },
  name: { value: "Refund" },
  backendDOMNodeId: 2,
};
const ROOT = { nodeId: "1", ignored: false, role: { value: "RootWebArea" }, childIds: ["2"] };

/** Claude's hands on a page of Electron's, which the test plays: `answers` gives what Chromium says to a command. */
async function opened(answers: Record<string, (params: { functionDeclaration?: string }) => unknown> = {}) {
  const asked: string[] = [];
  const debug = {
    isAttached: () => true,
    sendCommand: async (method: string, params: object) => {
      asked.push(method);
      if (answers[method]) return answers[method](params);
      if (method === "Accessibility.getFullAXTree") return { nodes: [ROOT, BUTTON] };
      if (method === "DOM.resolveNode") return { object: { objectId: "o" } };
      return { result: { value: { x: 0, y: 0, width: 9, height: 9 } } };
    },
  };
  const contents = Object.assign(new EventEmitter(), {
    ...{ id: 1, debugger: debug, loadURL: async () => undefined, isLoading: () => false, isDestroyed: () => false },
    reloadIgnoringCache: () => undefined as unknown,
    ...{ setWindowOpenHandler: () => undefined, getURL: () => "http://localhost:3000/", close: () => undefined },
    navigationHistory: { canGoBack: () => false },
  });
  const view = { webContents: contents, setVisible: () => undefined } as unknown as WebContentsView;
  const asks = new Proxy({}, { get: () => async () => undefined });
  const pages = new AppPages({
    session: { ...{ webRequest: asks, on: () => undefined }, ...plain(asks) } as unknown as Session,
    createView: () => view,
    window: () => null,
    platform: "darwin",
    menuKeys: () => [],
    onPage: () => undefined,
    log: { warn: () => undefined },
  });
  await pages.go("s1", "localhost:3000");
  const claude = new ClaudesApp(
    new AppServers(() => undefined),
    () => pages,
    () => "/work/shop",
  );
  const says = (level: string, message: string) =>
    contents.emit("console-message", { level, message, sourceId: "", lineNumber: 0 });
  /** Its answer, with all the waiting in between done at once. */
  const answer = async (...args: Parameters<ClaudesApp["answer"]>) => {
    const given = claude.answer(...args);
    await vi.runAllTimersAsync();
    return given as Promise<{ text?: string; error?: string }>;
  };
  return { asked, answer, claude, contents, says };
}
const plain = (asks: object) =>
  Object.fromEntries(
    [
      "setProxy",
      "setPermissionRequestHandler",
      "setPermissionCheckHandler",
      "setDevicePermissionHandler",
      "setSpellCheckerEnabled",
      "setCertificateVerifyProc",
    ].map((name) => [name, (asks as Record<string, unknown>)[name]]),
  );

const click = { do: "click", on: 2, name: "Refund" } as const;
const never = () => new Promise(() => undefined);

it("says that a click may have been done when the page stops answering in it, and does no more", async () => {
  const { answer, asked } = await opened({ "Runtime.callFunctionOn": never });
  const { error } = await answer("s1", { tool: "use_app", steps: [click, { do: "press", key: "Enter" }] });
  expect(error).toMatch(
    /^Step 1 \(click "Refund"\) may have been done, so look before you do it again: The page doesn't/,
  );
  expect(asked).not.toContain("Input.dispatchKeyEvent");
});

it("goes by the name after a reload among its steps, where one thing alone has it", async () => {
  let loaded = 0;
  const now = () => ({ ...BUTTON, backendDOMNodeId: 2 + loaded });
  let twice = false;
  const page = await opened({
    "Accessibility.getFullAXTree": () => ({
      nodes: twice
        ? [{ ...ROOT, childIds: ["2", "3"] }, now(), { ...now(), nodeId: "3", backendDOMNodeId: 99 }]
        : [
            { ...ROOT, childIds: ["2", "4"] },
            now(),
            { ...now(), nodeId: "4", role: { value: "StaticText" }, backendDOMNodeId: 50 + loaded },
          ],
    }),
  });
  page.contents.reloadIgnoringCache = () => (loaded += 1);
  const steps = [{ do: "reload" }, click] as const;
  expect((await page.answer("s1", { tool: "use_app", steps: [...steps] })).text).toContain("Done.");
  // Without the reload the number is one from an older page, which Claude has to read again.
  expect((await page.answer("s1", { tool: "use_app", steps: [click] })).error).toContain(
    "[2] is no longer on the page",
  );
  twice = true;
  expect((await page.answer("s1", { tool: "use_app", steps: [...steps] })).error).toContain(
    "[2] is no longer on the page",
  );
});

it("says what was done also when the page can't be read after it, or was gone before the ring", async () => {
  let reads = 0;
  const { answer } = await opened({
    "Accessibility.getFullAXTree": () => (++reads === 1 ? { nodes: [ROOT, BUTTON] } : never()),
    "Overlay.highlightQuad": () => Promise.reject(new Error("no page")),
  });
  const { text } = await answer("s1", { tool: "use_app", steps: [click] });
  expect(text).toMatch(/^Done\.[\s\S]*The page can't be read now\. The page doesn't answer/);
});

it("begins no step once the user has stopped Claude, and works again for the next call", async () => {
  const { answer, claude, asked } = await opened({
    "Runtime.callFunctionOn": () => {
      claude.stop("s1");
      return { result: { value: { x: 0, y: 0, width: 9, height: 9 } } };
    },
  });
  const steps = [click, { do: "press", key: "Enter" } as const];
  expect((await answer("s1", { tool: "use_app", steps })).error).toContain("stopped this after 1 of 2 steps");
  expect(asked).not.toContain("Input.dispatchKeyEvent");
  expect((await answer("s1", { tool: "use_app", steps: [{ do: "press", key: "Enter" }] })).text).toContain("Done.");
});

it("keeps the console until there is another page, and gives the newest of a long one", async () => {
  const { answer, contents, says } = await opened();
  const look = async () => (await answer("s1", { tool: "look_at_app", show: ["console"] })).text ?? "";
  says("error", "No till is open");
  // A download starts to go somewhere, and never gets there.
  contents.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
  expect(await look()).toContain("error: No till is open");
  contents.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
  says("info", "The new page's own");
  contents.emit("did-navigate", {}, "http://localhost:3000/", 200);
  expect(await look()).toMatch(/0 errors in its console[\s\S]*Console:\ninfo: The new page's own$/);
  for (let i = 0; i < 100; i++) says("error", `${i} ${"x".repeat(900)}`);
  const long = await look();
  expect(long.length).toBeLessThan(10_000);
  expect(long).toMatch(/Console:\n\(\d+ before these aren't shown\)\n[\s\S]*error: 99 x+$/);
});
