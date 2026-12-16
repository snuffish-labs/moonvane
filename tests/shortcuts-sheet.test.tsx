// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { shortcutGroups } from "../src/renderer/keys.js";
import { ShortcutsSheet } from "../src/renderer/shortcuts/ShortcutsSheet.js";
import "./setup-ui-sdk.js";

afterEach(cleanup);

/** vc's session keys, as `sessionShortcuts()` gives them. */
const session = [
  { group: "Chat", name: "Focus the message box", keys: "⌘L" },
  { group: "App", name: "Back to CLI", keys: "⇧⌘E" },
  { group: "Screen", name: "Send the screen to Claude", keys: "⇧⌘↵" },
  { group: "Pane", name: "Show or hide the Live pane", keys: "L" },
];

function sheet(mac = true, onClose = vi.fn()) {
  render(<ShortcutsSheet groups={shortcutGroups(mac, session)} onClose={onClose} />);
  return screen.getByRole("dialog", { name: "Keyboard shortcuts" });
}

const rowsOf = (title: string) =>
  within(screen.getByRole("region", { name: title }))
    .getAllByRole("term")
    .map((t) => `${t.textContent} ${t.nextElementSibling?.textContent}`);

describe("the shortcuts sheet", () => {
  it("lists the window's keys by where they work, with the session view's keys in their columns", () => {
    sheet();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Everywhere",
      "Needs you",
      "Session",
      "Screen and changes",
      "After Space",
    ]);
    expect(rowsOf("Everywhere")).toContain("Start a session ⌘N");
    expect(rowsOf("Session")).toContain("Focus the message box ⌘L");
    expect(rowsOf("Session")).toContain("Back to CLI ⇧⌘E");
    expect(rowsOf("Screen and changes")).toEqual(
      expect.arrayContaining(["Show or hide the Live pane L", "Mark the file viewed V"]),
    );
    expect(rowsOf("After Space")).toEqual(expect.arrayContaining(["Focus the pane on the left H", "Every key ?"]));
  });

  it("names Ctrl off a Mac", () => {
    sheet(false);
    expect(rowsOf("Everywhere")).toContain("Start a session CtrlN");
    expect(rowsOf("Session")).toContain("Show the Review tab, or the session Ctrl⇧R");
  });

  it("finds a shortcut by its name or its keys, and says when none matches", () => {
    const dialog = sheet();
    const find = within(dialog).getByRole("searchbox", { name: "Find a shortcut" });
    fireEvent.change(find, { target: { value: "live" } });
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["Show or hide the Live pane"]);
    fireEvent.change(find, { target: { value: "⇧⌘N" } });
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["Show home: what should Claude work on?"]);
    fireEvent.change(find, { target: { value: "zebra" } });
    expect(screen.queryAllByRole("term")).toEqual([]);
    expect(dialog.textContent).toContain("No shortcut matches “zebra”.");
  });

  it("opens with the search focused, so typing finds", async () => {
    const find = within(sheet()).getByRole("searchbox", { name: "Find a shortcut" });
    await waitFor(() => expect(document.activeElement).toBe(find));
  });

  it("closes with Close", () => {
    const onClose = vi.fn();
    sheet(true, onClose);
    fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
