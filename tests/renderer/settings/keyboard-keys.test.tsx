// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type KeysFile, keysIn, withKey } from "../../../src/main/settings/key-map.js";
import { isBound, isKey } from "../../../src/renderer/bound-keys.js";
import { KeyGroups } from "../../../src/renderer/settings/KeyboardKeys.js";
import { SETTINGS_START, settingsAt } from "../../../src/renderer/settings/place.js";
import { SettingsView } from "../../../src/renderer/settings/SettingsView.js";
import { type Shortcut, shortcutGroups } from "../../../src/renderer/shortcuts/shortcut-groups.js";
import { DEFAULT_KEYS, type ShortcutId } from "../../../src/shared/default-keys.js";
import type { SettingKey, SettingsBridge } from "../../../src/shared/ipc.js";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings.js";
import { pressKey } from "../../helpers/press-key.js";

afterEach(cleanup);

const none = async () => undefined;

/** Settings on `section`, over a keys.json that main's own code reads and changes. */
function settings(section: "Keyboard" | "Vim", first: KeysFile = {}) {
  let kept = first;
  const spies = {
    bindKey: vi.fn((_id: ShortcutId, _key: string | null) => {}),
    listenForKey: vi.fn(async (_on: boolean) => {}),
    onAction: vi.fn(async (_action: string) => {}),
    onChange: vi.fn(async (_key: SettingKey, _value: string | null) => {}),
    onBack: vi.fn(),
  };
  // biome-ignore lint/correctness/noComponentHookFactories: each test's page has a keys.json of its own.
  function Page() {
    const [file, setFile] = useState(first);
    const [at, setAt] = useState({ ...SETTINGS_START, ...settingsAt(section) });
    const [keyBridge] = useState<Pick<SettingsBridge, "bindKey" | "listenForKey">>(() => ({
      listenForKey: spies.listenForKey,
      bindKey: async (id, key) => {
        spies.bindKey(id, key);
        kept = withKey(kept, id, key, true);
        setFile(kept);
      },
    }));
    return (
      <SettingsView
        settings={{
          ...DEFAULT_SETTINGS,
          claude: { model: null, defaultMode: null, rules: { allow: [], ask: [], deny: [] } },
          file: "~/.config/moonvane/settings.json",
          launchAtLogin: false,
          keyMap: keysIn(file, true).keys,
          always: {},
          keysFile: "~/.config/moonvane/keys.json",
          libraryFolder: "~/.config/moonvane/library",
        }}
        effort={null}
        onChange={spies.onChange}
        onRemoveRule={none}
        onRemoveAlways={none}
        onPutAlways={none}
        onForgetFolder={none}
        onAction={spies.onAction}
        onForgetTour={none}
        accounts={null}
        servers={null}
        library={{ list: async () => ({ own: [], ownProblem: null, projects: [] }), onChange: () => () => {} }}
        onLibrary={none}
        optOut={{
          repos: async () => [],
          neverRead: none,
          readAgain: none,
          pickRepoCheckout: async () => null,
          clearRepoCheckout: none,
        }}
        server={null}
        phone={{ onChange: () => () => {}, look: none, offer: none, withdraw: none, remove: none, openTailscale: none }}
        keyBridge={keyBridge}
        projects={[]}
        onSetProject={none}
        onAbout={none}
        mac
        at={at}
        onAt={setAt}
        onBack={spies.onBack}
      />
    );
  }
  render(<Page />);
  return spies;
}

const RENAME = "Rename the session";
const DONE = "Mark the session done, or not done";
const row = (name: string) => {
  const found = screen.getByText(name, { selector: "li *" }).closest("li");
  if (!found) throw new Error(`no row ${name}`);
  return found;
};
/** The box with a shortcut's key. */
const box = (name: string) => within(row(name)).getByRole("button", { name: new RegExp(`^${name}: `) });
/** A group of the page: the keys that work in one place. */
const group = (name: string) => within(screen.getByRole("list", { name }));
const sectionShown = () =>
  within(screen.getByRole("navigation", { name: "Settings sections" }))
    .getAllByRole("button")
    .find((b) => b.getAttribute("aria-current") === "page")?.textContent;

describe("Settings › Keyboard", () => {
  it("gives a shortcut the next key pressed, says what it was, and takes it back", async () => {
    const { bindKey, listenForKey } = settings("Keyboard");
    expect(row(RENAME).textContent).toBe(`${RENAME}⌘R`);
    expect(screen.queryByText(/changed$/)).toBeNull();
    fireEvent.click(box(RENAME));
    expect(row(RENAME).textContent).toBe(`${RENAME}Esc keeps ⌘RPress the new key`);
    expect(listenForKey.mock.calls).toEqual([[true]]);

    pressKey("F2", box(RENAME));
    await waitFor(() => expect(row(RENAME).textContent).toBe(`${RENAME}was ⌘RResetF2`));
    expect(bindKey.mock.calls).toEqual([["session.rename", "F2"]]);
    // Said after the row is drawn, so it can come a moment later.
    await waitFor(() => expect(listenForKey.mock.calls).toEqual([[true], [false]]));
    expect(screen.getByText("1 changed")).toBeTruthy();

    fireEvent.click(within(row(RENAME)).getByRole("button", { name: `Reset ${RENAME} to ⌘R` }));
    await waitFor(() => expect(row(RENAME).textContent).toBe(`${RENAME}⌘R`));
    expect(document.activeElement).toBe(box(RENAME));
    expect(bindKey).toHaveBeenLastCalledWith("session.rename", null);
    expect(screen.queryByText(/changed$/)).toBeNull();
  });

  it("keeps the key on Esc, on its own key and when you go on, and one row at a time waits", () => {
    const { bindKey, listenForKey, onBack } = settings("Keyboard");
    const waiting = () => screen.queryAllByText("Press the new key").length;
    fireEvent.click(box(RENAME));
    box(RENAME).focus();
    pressKey("Shift", box(RENAME));
    expect(waiting()).toBe(1);
    pressKey("Escape", box(RENAME));
    expect([waiting(), document.activeElement]).toEqual([0, box(RENAME)]);

    fireEvent.click(box(RENAME));
    pressKey("Mod+R", box(RENAME));
    expect(waiting()).toBe(0);

    fireEvent.click(box(RENAME));
    act(() => box(DONE).focus());
    expect(waiting()).toBe(0);
    fireEvent.click(box(DONE));
    expect(row(DONE).textContent).toContain("Press the new key");
    expect(listenForKey.mock.calls.flat()).toEqual([true, false, true, false, true, false, true]);
    expect(bindKey).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
  });

  it("hears the next key also when a hint pressed the box, which gives it no focus", async () => {
    const { bindKey } = settings("Keyboard");
    act(() => box(RENAME).click());
    pressKey("F2");
    await waitFor(() => expect(bindKey).toHaveBeenCalledWith("session.rename", "F2"));
  });

  it("leaves no key to the window's own shortcuts while it waits", () => {
    settings("Keyboard");
    const heard = vi.fn();
    const onKey = (e: KeyboardEvent) => (isKey(e, "leader", true) || isBound(e, true)) && heard();
    window.addEventListener("keydown", onKey, true);
    try {
      fireEvent.click(box(RENAME));
      pressKey("Space", box(RENAME));
      expect(heard).not.toHaveBeenCalled();
      pressKey("Escape", box(RENAME));
      pressKey("Space", box(RENAME));
      expect(heard).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("keydown", onKey, true);
    }
  });

  it("refuses a key that is taken, names what has it, and goes there", () => {
    const { bindKey, listenForKey } = settings("Keyboard");
    fireEvent.click(box(RENAME));
    pressKey("Mod+J", box(RENAME));
    expect(screen.getByRole("alert").textContent).toBe(
      "✗ ⌘J is taken: Go to the next card that waits, in Everywhere. Press another key, or Esc to keep ⌘R.",
    );
    expect(box(RENAME).textContent).toBe("⌘J");
    // It still waits, so the next key is another try.
    pressKey("Mod+D", box(RENAME));
    expect(screen.getByRole("alert").textContent).toMatch(
      /^✗ ⌘D is taken: Mark the session done, or not done, in Session\./,
    );
    pressKey("Mod+J", box(RENAME));

    fireEvent.click(screen.getByRole("button", { name: "Go to the next card that waits" }));
    expect(document.activeElement).toBe(box("Go to the next card that waits"));
    expect(listenForKey).toHaveBeenLastCalledWith(false);
    expect(bindKey).not.toHaveBeenCalled();
  });

  it("goes on waiting with the focus on what has the key: another key is a try, Esc keeps the old one", async () => {
    const { bindKey, onBack } = settings("Keyboard");
    const refuse = () => {
      fireEvent.click(box(RENAME));
      pressKey("Mod+J", box(RENAME));
      const link = screen.getByRole("button", { name: "Go to the next card that waits" });
      act(() => link.focus());
      return link;
    };
    pressKey("Escape", refuse());
    expect([row(RENAME).textContent, document.activeElement]).toEqual([`${RENAME}⌘R`, box(RENAME)]);
    // ↵ is the link's own.
    const link = refuse();
    expect(fireEvent.keyDown(link, { key: "Enter" })).toBe(true);
    pressKey("F2", link);
    await waitFor(() => expect(row(RENAME).textContent).toContain("was ⌘R"));
    expect(bindKey.mock.calls).toEqual([["session.rename", "F2"]]);
    expect(document.activeElement).toBe(box(RENAME));
    expect(onBack).not.toHaveBeenCalled();
  });

  it("goes to the row that has the key once, and leaves you where you go after", () => {
    settings("Keyboard");
    const search = screen.getByRole("searchbox", { name: "Search settings" });
    for (const [key, name] of [
      ["Mod+J", "Go to the next card that waits"],
      ["Mod+3", "Show workspace 1 to 9"],
    ] as const) {
      fireEvent.click(box("Jump with the palette"));
      pressKey(key, box("Jump with the palette"));
      fireEvent.click(screen.getByRole("button", { name }));
      expect(row(name).contains(document.activeElement)).toBe(true);
      act(() => search.focus());
      fireEvent.change(search, { target: { value: "theme" } });
      fireEvent.change(search, { target: { value: "" } });
      expect(row(name)).toBeTruthy();
      expect(document.activeElement).toBe(search);
    }
  });

  it("goes to a fixed key's row too", () => {
    settings("Keyboard");
    fireEvent.click(box("Jump with the palette"));
    pressKey("Mod+3", box("Jump with the palette"));
    fireEvent.click(screen.getByRole("button", { name: "Show workspace 1 to 9" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(row("Show workspace 1 to 9"));
  });

  it("says why main refuses a key, on the row", async () => {
    settings("Keyboard");
    fireEvent.click(box(RENAME));
    pressKey("Mod+C", box(RENAME));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("✗ ⌘C can't be used: it is Copy in the menu. Esc keeps ⌘R.");
    expect(row(RENAME).contains(alert)).toBe(true);
  });

  it("doesn't take a key back from another shortcut with Reset", async () => {
    const { bindKey } = settings("Keyboard", { "session.rename": "F2", "session.done": "Mod+R" });
    fireEvent.click(within(row(RENAME)).getByRole("button", { name: `Reset ${RENAME} to ⌘R` }));
    expect(screen.getByRole("alert").textContent).toBe(
      `✗ ⌘R is taken: ${DONE}, in Session. Give that one another key first.`,
    );
    expect(box(RENAME).textContent).toBe("F2");
    expect(bindKey).not.toHaveBeenCalled();
  });

  it("shows a fixed key without a box, and why it is fixed", () => {
    settings("Keyboard");
    const texts = [
      ["Leave the text field", "Same in every app", "Esc"],
      ["Show workspace 1 to 9", "These go together", "⌘1–9"],
      ["Go to the list's first or last row", "Keys one after the other", "gg / G"],
    ] as const;
    for (const [name, why, key] of texts) {
      expect(row(name).textContent).toBe(`${name}${why}${key}`);
      expect(within(row(name)).queryByRole("button")).toBeNull();
    }
    expect(row("Send the message").textContent).toMatch(/↵$/);
    expect(row("Link a work item, in a comment on one").textContent).toContain("Typed in the text");
  });

  it("shows the keys of every place on the page, each under its name", () => {
    settings("Keyboard");
    const titles = shortcutGroups(true, DEFAULT_KEYS).map((g) => g.title);
    const region = within(screen.getByRole("region", { name: "Keyboard" }));
    const names = region.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(names.filter((n) => n !== "Review, PR only")).toEqual(titles);
    expect(group("Everywhere").getByText("Jump with the palette")).toBeTruthy();
    expect(group("Session").getByText(RENAME)).toBeTruthy();
  });

  it("shows both rows of a shortcut that does two things in a tab, and leaves neither behind", () => {
    const bridge = { bindKey: none, listenForKey: none };
    const changes = { keys: DEFAULT_KEYS, mac: true, bridge, shownError: () => {}, onShow: () => {} };
    const done = { id: "session.done", keys: "⌘D", name: "Mark it done" } as const;
    const ask = { id: "session.message", keys: "⌘L", name: "Ask about the code" } as const;
    const chat = { ...ask, name: "Go to the message box" };
    const review = (...rows: Shortcut[]) => (
      <KeyGroups groups={[{ title: "Review", rows }]} changes={changes} goal={{ row: null, onLeft: () => {} }} />
    );
    const names = () => screen.getAllByRole("listitem").map((li) => li.firstElementChild?.textContent);
    const { rerender } = render(review(done, ask, chat));
    expect(names()).toEqual([done.name, ask.name, chat.name]);
    rerender(review(chat));
    expect(names()).toEqual([chat.name]);
  });

  it("shows Review's keys for a pull request under a heading of their own", () => {
    settings("Keyboard");
    const only = group("Review, PR only");
    expect(only.getByText("Add the suggestion to your review")).toBeTruthy();
    expect(only.queryByText("Go to the chat's message box, in a session's Review")).toBeNull();
  });

  it("resets every key and opens keys.json, and has the switch for any app", async () => {
    const { onAction, onChange } = settings("Keyboard");
    expect(screen.getByText("Saved as you change · ~/.config/moonvane/keys.json")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reset all" }));
    fireEvent.click(screen.getByRole("button", { name: "Open keys.json" }));
    await waitFor(() => expect(onAction.mock.calls).toEqual([["resetKeyMap"], ["openKeyMap"]]));
    fireEvent.click(screen.getByRole("switch", { name: "Next waiting card from any app" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("systemJump", "off"));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "keys.json" } });
    fireEvent.click(screen.getByRole("button", { name: "Open keys.json" }));
    expect(screen.getByRole("button", { name: "Reset all" })).toBeTruthy();
    await waitFor(() => expect(onAction).toHaveBeenCalledTimes(3));
  });

  it("says so when another app took the key for any app while a row waited", async () => {
    const { listenForKey } = settings("Keyboard");
    listenForKey.mockImplementation(async (on) => {
      if (!on) throw new Error("Another app took ⌥⌘J meanwhile");
    });
    fireEvent.click(box("Jump with the palette"));
    pressKey("Escape", box("Jump with the palette"));
    expect((await screen.findByRole("alert")).textContent).toBe("Another app took ⌥⌘J meanwhile");
  });
});

describe("Settings › Vim", () => {
  const key = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}: `) });

  it("changes its three keys as Keyboard does", async () => {
    const { bindKey } = settings("Vim");
    fireEvent.click(key("Hint key"));
    expect(screen.getByText("Esc keeps F")).toBeTruthy();
    pressKey(",", key("Hint key"));
    await waitFor(() => expect(key("Hint key").textContent).toBe(","));
    expect(bindKey.mock.calls).toEqual([["hints", ","]]);
    // Keyboard, on the same page, says it too.
    expect(within(screen.getByRole("region", { name: "Vim" })).getByText("was F")).toBeTruthy();
  });

  it("goes to Keyboard for what has the key", () => {
    settings("Vim");
    fireEvent.click(key("Leader key"));
    pressKey("Mod+D", key("Leader key"));
    fireEvent.click(screen.getByRole("button", { name: DONE }));
    expect(sectionShown()).toBe("Keyboard");
    expect(document.activeElement).toBe(box(DONE));
  });
});
