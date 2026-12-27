// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContextMenu } from "../../src/ui/components/Menu.js";
import "../helpers/setup-ui-sdk.js";

afterEach(cleanup);

function menu(run = vi.fn()) {
  render(
    <>
      <ContextMenu
        top={{ kind: "header", ring: "idle", name: "Docs sweep", folder: "~/code/kladler" }}
        groups={[
          [
            { label: "Rename", keys: "⌘R", onSelect: () => run("rename") },
            { label: "Back to CLI", disabled: true, onSelect: () => run("back") },
            { label: "Archive", destructive: true, onSelect: () => run("archive") },
          ],
          [
            {
              label: "Place in this workspace",
              groups: [[{ label: "Beside", keys: "V", onSelect: () => run("beside") }]],
            },
          ],
        ]}
      >
        <button type="button">row</button>
      </ContextMenu>
      <button type="button">elsewhere</button>
    </>,
  );
  return run;
}

const row = () => screen.getByRole("button", { name: "row" });
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init }));
/** What Chromium sends for ⇧F10 and the Menu key: a `contextmenu` event on the focused element, not made by the mouse. */
const keyboardMenu = () => act(() => void fireEvent.contextMenu(document.activeElement ?? document.body));
/** The item the keys are on: ui-sdk gives the highlighted item focus. */
const on = () => document.activeElement?.textContent;

describe("the right-click menu", () => {
  it("opens at the pointer on a right-click, headed by what it acts on", () => {
    menu();
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.contextMenu(row(), { button: 2, clientX: 40, clientY: 50 });
    const open = screen.getByRole("menu", { name: "Docs sweep" });
    expect(open.style.inset).toBe("50px auto auto 40px");
    expect(within(open).getByText("~/code/kladler")).toBeTruthy();
    expect(within(open).getByText("⌘R")).toBeTruthy();
  });

  it("keeps its own keys from the view it opens in, but not the window's", () => {
    const view = vi.fn();
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: stands in for a view with keys of its own
      <div onKeyDown={(e) => view(e.key)}>
        <ContextMenu top={{ kind: "none", label: "Line" }} groups={[[{ label: "Copy line", onSelect: vi.fn() }]]}>
          <button type="button">line</button>
        </ContextMenu>
      </div>,
    );
    fireEvent.contextMenu(screen.getByRole("button", { name: "line" }), { button: 2 });
    const open = screen.getByRole("menu", { name: "Line" });
    fireEvent.keyDown(open, { key: "v" });
    fireEvent.keyDown(open, { key: "k", ctrlKey: true });
    expect(view.mock.calls).toEqual([["k"]]);
    fireEvent.keyDown(open, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(view).toHaveBeenCalledOnce();
  });

  it("opens for the focused row on ⇧F10, moves with ↑↓ and runs the item ↵ is on", async () => {
    const run = menu();
    row().focus();
    keyboardMenu();
    await waitFor(() => expect(on()).toBe("Rename⌘R"));
    press("ArrowDown");
    press("ArrowDown");
    expect(on()).toBe("Archive");
    press("ArrowUp");
    press("ArrowUp");
    expect(on()).toBe("Rename⌘R");
    press("ArrowUp");
    expect(on()).toBe("Place in this workspace›");
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");
    press("Enter");
    expect(run).toHaveBeenCalledExactlyOnceWith("archive");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("leaves an item that is off alone on ↵", async () => {
    const run = menu();
    row().focus();
    keyboardMenu();
    await waitFor(() => expect(on()).toBe("Rename⌘R"));
    press("ArrowDown");
    expect(on()).toBe("Back to CLI");
    press("Enter");
    expect(run).not.toHaveBeenCalled();
  });

  it("opens a submenu with → and closes it with ←, leaving the menu open", async () => {
    const run = menu();
    row().focus();
    keyboardMenu();
    await waitFor(() => expect(on()).toBe("Rename⌘R"));
    press("ArrowUp");
    expect(on()).toBe("Place in this workspace›");
    press("ArrowRight");
    await waitFor(() => expect(screen.getAllByRole("menu")).toHaveLength(2));
    await waitFor(() => expect(on()).toBe("BesideV"));
    press("ArrowLeft");
    await waitFor(() => expect(screen.getAllByRole("menu")).toHaveLength(1));
    press("ArrowRight");
    await waitFor(() => expect(on()).toBe("BesideV"));
    const view = vi.fn();
    const listen = (e: KeyboardEvent) => view(e.key);
    document.addEventListener("keydown", listen);
    fireEvent.keyDown(screen.getAllByRole("menu")[1] as HTMLElement, { key: "x" });
    fireEvent.keyDown(screen.getAllByRole("menu")[1] as HTMLElement, { key: "k", ctrlKey: true });
    document.removeEventListener("keydown", listen);
    expect(view.mock.calls).toEqual([["k"]]);
    press("Enter");
    expect(run).toHaveBeenCalledExactlyOnceWith("beside");
  });

  it("closes on Esc with focus back on the row, and on a click outside", async () => {
    menu();
    row().focus();
    keyboardMenu();
    await waitFor(() => expect(on()).toBe("Rename⌘R"));
    press("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(row()));
    fireEvent.contextMenu(row(), { button: 2, clientX: 1, clientY: 1 });
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole("button", { name: "elsewhere" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("marks the row it is open on while it is open", () => {
    menu();
    fireEvent.contextMenu(row(), { button: 2, clientX: 1, clientY: 1 });
    expect(row().parentElement?.hasAttribute("data-open")).toBe(true);
  });
});

describe("the menu's tops", () => {
  const open = (top: ComponentProps<typeof ContextMenu>["top"]) => {
    render(
      <ContextMenu top={top} groups={[[{ label: "Copy line", onSelect: () => {} }]]}>
        <button type="button">row</button>
      </ContextMenu>,
    );
    fireEvent.contextMenu(row(), { button: 2, clientX: 1, clientY: 1 });
    return screen.getByRole("menu");
  };

  it("starts with one title line, which the caps label style puts in capitals", () => {
    const menu = open({ kind: "title", title: "src/main.ts · line 1134" });
    expect(menu.getAttribute("aria-label")).toBe("src/main.ts · line 1134");
    expect(menu.querySelector(".kd-ctx-title")?.textContent).toBe("src/main.ts · line 1134");
    expect(menu.querySelector(".kd-ctx-head")).toBeNull();
  });

  it("starts with nothing, and is named by its label", () => {
    const menu = open({ kind: "none", label: "src/a.ts" });
    expect(menu.getAttribute("aria-label")).toBe("src/a.ts");
    expect(menu.querySelector(".kd-ctx-head, .kd-ctx-title")).toBeNull();
    expect(within(menu).getAllByRole("menuitem")).toHaveLength(1);
  });

  it("opens no menu of its own on a right-click over selected text, so the OS's Copy works", () => {
    render(
      <ContextMenu top={{ kind: "none", label: "x" }} groups={[[{ label: "Copy line", onSelect: () => {} }]]}>
        <p>some code</p>
      </ContextMenu>,
    );
    const text = screen.getByText("some code");
    window.getSelection()?.selectAllChildren(text);
    fireEvent.contextMenu(text, { button: 2, clientX: 1, clientY: 1 });
    expect(screen.queryByRole("menu")).toBeNull();
    window.getSelection()?.removeAllRanges();
    fireEvent.contextMenu(text, { button: 2, clientX: 1, clientY: 1 });
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("opens no menu of its own on a text field or a link inside it, so the OS's Paste and spelling fixes work", () => {
    render(
      <ContextMenu top={{ kind: "none", label: "x" }} groups={[[{ label: "Open", onSelect: () => {} }]]}>
        <div>
          <p>a card</p>
          <input aria-label="answer" />
          <a href="https://example.com">the pull request</a>
        </div>
      </ContextMenu>,
    );
    fireEvent.contextMenu(screen.getByLabelText("answer"), { button: 2, clientX: 1, clientY: 1 });
    fireEvent.contextMenu(screen.getByText("the pull request"), { button: 2, clientX: 1, clientY: 1 });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.contextMenu(screen.getByText("a card"), { button: 2, clientX: 1, clientY: 1 });
    expect(screen.getByRole("menu")).toBeTruthy();
  });
});
