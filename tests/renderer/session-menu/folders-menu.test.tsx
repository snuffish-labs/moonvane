// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { FoldersMenu } from "../../../src/renderer/session-menu/FoldersMenu.js";

afterEach(cleanup);

const SHOP = "/home/me/work/shop-web";
const API = "/home/me/work/checkout-api";
const DOCS = "/home/me/work/docs-site";

function menuOf(folders?: string[]) {
  const calls = {
    recentFolders: vi.fn(async () => [SHOP, API].map((path) => ({ path, name: "", lastUsed: 0, sessions: 1 }))),
    setFolders: vi.fn(async (): Promise<void> => undefined),
    pickFolder: vi.fn(async (): Promise<string | null> => DOCS),
  };
  window.moonvane = calls as unknown as typeof window.moonvane;
  const onError = vi.fn();
  const session = { id: "1", cwd: SHOP };
  const shown = (its?: string[]) => (
    <FoldersMenu session={{ ...session, ...(its && { folders: its }) }} {...{ onError }} />
  );
  const { rerender } = render(shown(folders));
  return { ...calls, onError, says: (its: string[]) => rerender(shown(its)) };
}

const trigger = () => screen.getByRole("button", { name: /^Works in/ });
async function open() {
  await act(async () => void fireEvent.click(trigger()));
  return screen.getByRole("menu", { name: "Works in" });
}
const ticks = () =>
  screen.getAllByRole("menuitemcheckbox").map((row) => [row.title, row.getAttribute("aria-checked") === "true"]);
const tick = (name: RegExp) => act(async () => void fireEvent.click(screen.getByRole("menuitemcheckbox", { name })));

it("gives a running session another folder, and takes it back, from a menu that stays open", async () => {
  const { setFolders, says } = menuOf();
  const menu = await open();
  // The folder it started in stays, so it has no box.
  expect(within(menu).getByText("shop-web").closest("[role^=menuitem]")).toBeNull();
  expect(ticks()).toEqual([[API, false]]);
  await tick(/^checkout-api/);
  expect(setFolders).toHaveBeenLastCalledWith("1", [API]);
  says([API]);
  expect(trigger().textContent).toBe("Works inshop-web + 1›");
  await tick(/^checkout-api/);
  expect(setFolders).toHaveBeenLastCalledWith("1", []);
});

it("keeps the first of two ticks made before main has answered", async () => {
  const { setFolders } = menuOf([DOCS]);
  setFolders.mockImplementation(() => new Promise(() => undefined));
  await open();
  await tick(/^checkout-api/);
  await tick(/^docs-site/);
  expect(setFolders.mock.calls).toEqual([
    ["1", [DOCS, API]],
    ["1", [API]],
  ]);
  // One you took off is still there to tick again.
  expect(ticks()).toEqual([
    [API, true],
    [DOCS, false],
  ]);
});

it("adds a folder from the system's picker, and says why one wasn't added", async () => {
  const { setFolders, onError } = menuOf([API]);
  setFolders.mockRejectedValue(new Error("shop-web-pr-7 holds a teammate's pull request"));
  const menu = await open();
  await act(async () => void fireEvent.click(within(menu).getByRole("menuitem", { name: /^Choose another/ })));
  expect(setFolders).toHaveBeenCalledExactlyOnceWith("1", [API, DOCS]);
  expect(onError).toHaveBeenCalledWith(
    "Couldn't change the session's folders: shop-web-pr-7 holds a teammate's pull request",
  );
  expect(trigger().textContent).toBe("Works inshop-web + 1›");
});
