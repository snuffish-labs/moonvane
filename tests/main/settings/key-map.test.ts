import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { keysIn, readKeysFile, watchKeyMap, withKey } from "../../../src/main/settings/key-map.js";
import { DEFAULT_KEYS, type ShortcutId } from "../../../src/shared/default-keys.js";
import { holderOf } from "../../../src/shared/shortcut-list.js";

const file = (content?: string) => {
  const f = join(mkdtempSync(join(tmpdir(), "kladler-keys-")), "keys.json");
  if (content !== undefined) writeFileSync(f, content);
  return f;
};

describe("the key map", () => {
  it("has every shortcut on its own key until keys.json says otherwise", async () => {
    expect(keysIn(await readKeysFile(file()), true)).toEqual({ keys: DEFAULT_KEYS, wrong: new Map() });
    // The three entries of an older MoonVane, in the case it wrote them.
    const older = await readKeysFile(file('{"leader":",","hints":"y","command":";"}'));
    expect(keysIn(older, true).keys).toEqual({ ...DEFAULT_KEYS, leader: ",", hints: "Y", command: ";" });
    await expect(readKeysFile(file("[]"))).rejects.toThrow(/is not an object/);
  });

  it("takes a key however it is written", () => {
    for (const [written, key] of [
      ["shift+mod+u", "Mod+Shift+U"],
      ["Mod+ö", "Mod+Ö"],
      ["Mod++", null],
      ["F9", "F9"],
      ["Shift+;", ";"],
      ["Mod+Backspace", null],
    ] as const) {
      const { keys, wrong } = keysIn({ "window.history": written }, true);
      expect([keys["window.history"], wrong.size]).toEqual(key ? [key, 0] : [DEFAULT_KEYS["window.history"], 1]);
    }
  });

  it("says what is wrong with an entry, and leaves its shortcut on its own key", () => {
    for (const [id, value, why] of [
      [
        "window.palette",
        "Mod+J",
        '"window.palette" can\'t be ⌘J: “Go to the next card that waits” in Everywhere has it',
      ],
      ["leader", "j", /^"leader" can't be J: “Move through the list: .+” in Everywhere has it$/],
      ["hints", ":", '"hints" can\'t be :: “Open the command line at the status bar” in Everywhere has it'],
      ["window.palette", "Mod+C", '"window.palette" can\'t be ⌘C: it is Copy in the menu'],
      ["window.palette", "Mod+Alt+I", '"window.palette" can\'t be ⌥⌘I: it is Developer tools in the menu'],
      ["window.palette", "Mod+Enter", '"window.palette" can\'t be ⌘↵: it means the same in every app'],
      ["window.palette", "Space", '"window.palette" can\'t be Space: it presses what has the focus'],
      ["window.palette", "Mod+Alt+/", '"window.palette" can\'t be ⌥⌘/: ⌥ makes another sign or letter of it'],
      ["window.palette", "Alt+ö", '"window.palette" can\'t be ⌥Ö: ⌥ makes another sign or letter of it'],
      ["window.nextCardAnywhere", "Y", /^"window.nextCardAnywhere" can't be Y: it works in every app/],
      ["window.nextCardAnywhere", "Mod+Å", /be ⌘Å: .+ an F key, or one of A to Z or a digit with ⌘, ⌃ or ⌥$/],
      ["window.nextCardAnywhere", "Mod+Alt+Delete", /^"window.nextCardAnywhere" can't be ⌥⌘Delete: it works in every/],
      ["plan.save", "S", '"plan.save" can\'t be S: you press it while you type, and S changes the text'],
      ["write.markdown", "%", /^"write.markdown" can't be %: you press it while you type/],
      ["review.suggest", "%", /^"review.suggest" can't be %: you press it while you type/],
      ["handoff.save", "Mod+Delete", /^"handoff.save" can't be ⌘Delete: you press it while you type/],
      ["window.palette", "Hyper+K", /^"window.palette" must be a key, such as F2, R or Mod\+Shift\+R, not "Hyper\+K"$/],
      ["window.palette", 7, /not 7$/],
      ["leader", "ab", /^"leader" must be a key/],
      ["window.palete", "F4", 'there is no shortcut "window.palete"'],
    ] as const) {
      const { keys, wrong } = keysIn({ [id]: value }, true);
      expect(wrong.get(id)).toEqual(typeof why === "string" ? why : expect.stringMatching(why));
      expect(keys).toEqual(DEFAULT_KEYS);
    }
  });

  it("has Ctrl as a key of its own on a Mac alone", () => {
    expect(keysIn({ "window.palette": "Ctrl+K" }, true).keys["window.palette"]).toBe("Ctrl+K");
    expect(keysIn({ "window.palette": "Ctrl+K" }, false).wrong.get("window.palette")).toBe(
      '"window.palette" can\'t be "Ctrl+K": only a Mac has Ctrl beside Mod, so write Mod for Ctrl',
    );
    expect(keysIn({ "window.palette": "Mod+H" }, false).wrong.size).toBe(0);
  });

  it("names the keys that this system has", () => {
    const { wrong } = keysIn({ "window.nextCardAnywhere": "Mod+Alt+Å" }, false);
    expect(wrong.get("window.nextCardAnywhere")).toMatch(/be CtrlAltÅ: .+ a digit with Ctrl or Alt$/);
  });

  it("has a sign with Alt off a Mac, where Alt types nothing", () => {
    expect(keysIn({ "window.palette": "Mod+Alt+/" }, false).keys["window.palette"]).toBe("Mod+Alt+/");
  });

  it("swaps two keys, and gives one that two ask for to the first", () => {
    const swapped = { "window.palette": "Mod+J", "window.nextCard": "Mod+K" };
    expect(keysIn(swapped, true)).toEqual({ keys: { ...DEFAULT_KEYS, ...swapped }, wrong: new Map() });
    const both = keysIn({ "window.palette": "F4", "window.history": "F4" }, true);
    expect(both.keys).toEqual({ ...DEFAULT_KEYS, "window.palette": "F4" });
    expect(both.wrong.get("window.history")).toMatch(/“Jump with the palette”/);
    // The palette's own key went to another, so when it can't have the one it asks for, that one can't have it either.
    const chain = keysIn({ "window.nextCard": "Mod+K", "window.palette": "Mod+C" }, true);
    expect([chain.keys, [...chain.wrong.keys()]]).toEqual([DEFAULT_KEYS, ["window.palette", "window.nextCard"]]);
  });

  it("goes on with a file from before the check, whose Vim key only some views have", () => {
    const older = { hints: "n" };
    expect(keysIn(older, true).keys.hints).toBe("N");
    expect(withKey(older, "leader", ",", true)).toEqual({ hints: "n", leader: "," });
    expect(() => withKey({}, "hints", "n", true)).toThrow(
      "N is taken: “Go back to now, in Performance” in Everywhere has it",
    );
  });

  it("moves a shortcut that came later off a key the file already gave to another, and never the other way", () => {
    const older = { "window.palette": "Mod+Shift+K" };
    const { keys, wrong } = keysIn(older, true);
    expect(wrong.size).toBe(0);
    expect(keys).toEqual({ ...DEFAULT_KEYS, ...older, "window.sessionAbove": "Mod+Alt+Shift+K" });
    const both = { ...older, "window.history": "Mod+Alt+Shift+K", "session.done": "F4" };
    expect(keysIn(both, true)).toEqual({
      keys: { ...DEFAULT_KEYS, ...both, "window.sessionAbove": "F3" },
      wrong: new Map(),
    });
    const home = { "window.home": "Shift+I" };
    expect(keysIn(home, true)).toEqual({
      keys: { ...DEFAULT_KEYS, ...home, "window.pipelines": "Mod+Alt+Shift+I" },
      wrong: new Map(),
    });
    // A key asked for now is still refused, and so is the shortcut's own while the other has it.
    expect(() => withKey({}, "window.palette", "Mod+Shift+K", true)).toThrow("⇧⌘K is taken: “Show the session above");
    expect(() => withKey(older, "window.sessionAbove", null, true)).toThrow("⇧⌘K is taken: “Jump with the palette”");
    expect(keysIn(withKey(older, "window.palette", null, true), true).keys).toEqual(DEFAULT_KEYS);
  });

  it("keeps a key the file gave away before the Library had it, and moves the Library's shortcut", () => {
    const older = { "window.history": "Mod+Shift+Y", "window.palette": "F2" };
    expect(keysIn(older, true)).toEqual({
      keys: { ...DEFAULT_KEYS, ...older, "window.library": "Mod+Alt+Shift+Y", "library.rename": "Mod+Alt+R" },
      wrong: new Map(),
    });
    // With the key it would move to taken as well, it gets the first F key that is free.
    const both = { ...older, "window.home": "Mod+Alt+R" };
    expect(keysIn(both, true).keys["library.rename"]).toBe("F3");
    expect(() => withKey({}, "window.palette", "F2", true)).toThrow(
      "F2 is taken: “Rename the picked template, in the Library” in",
    );
  });

  it("keeps a key the file gave away before the Library's editor had it, and saves from inside the source", () => {
    const older = { "library.find": "Mod+S", "library.view": "E" };
    expect(keysIn(older, true)).toEqual({
      keys: { ...DEFAULT_KEYS, ...older, "library.save": "Mod+Alt+S", "library.edit": "Mod+Alt+E" },
      wrong: new Map(),
    });
    // Save acts while you write, so it can't have a key that writes a letter.
    expect(() => withKey({}, "library.save", "S", true)).toThrow();
    expect(withKey({}, "library.edit", "T", true)["library.edit"]).toBe("T");
  });

  it("has History on ⌘H, and Ctrl+H elsewhere, which the Mac's menu no longer keeps for Hide", () => {
    expect(DEFAULT_KEYS["window.history"]).toBe("Mod+H");
    for (const mac of [true, false]) expect(keysIn({}, mac)).toEqual({ keys: DEFAULT_KEYS, wrong: new Map() });
    // Any shortcut can have the key now, on a Mac too; Hide others keeps its own.
    expect(keysIn({ "window.history": "F4", "window.home": "Mod+H" }, true).wrong.size).toBe(0);
    expect(() => withKey({}, "window.home", "Mod+Alt+H", true)).toThrow("⌥⌘H can't be used: it is Hide others");
  });

  it("keeps the key you chose for History, and gives History its old key while another shortcut has ⌘H", () => {
    const own = { "window.history": "Mod+Alt+Y" };
    expect(keysIn(own, true)).toEqual({ keys: { ...DEFAULT_KEYS, ...own }, wrong: new Map() });
    // A file from before could give Ctrl+H to another shortcut, where no menu had it: that one keeps it.
    const older = { "window.home": "Mod+H" };
    for (const mac of [true, false])
      expect(keysIn(older, mac)).toEqual({
        keys: { ...DEFAULT_KEYS, ...older, "window.history": "Mod+Y" },
        wrong: new Map(),
      });
    // With its old key taken as well, History gets the first F key that is free: F2 renames in the Library.
    const both = { ...older, "window.pulls": "Mod+Y" };
    expect(keysIn(both, false).keys).toEqual({ ...DEFAULT_KEYS, ...both, "window.history": "F3" });
    // No two shortcuts that work in one place share a key, whatever the file gave away.
    for (const file of [{}, own, older, both]) {
      const { keys } = keysIn(file, false);
      const ids = Object.keys(keys) as ShortcutId[];
      expect(ids.flatMap((id) => holderOf(id, keys[id], keys) ?? [])).toEqual([]);
    }
  });

  it("changes one entry, and drops it for the shortcut's own key", () => {
    const other = { "window.history": "F4", "queue.skip": "F3" };
    const changed = withKey(other, "window.palette", "mod+shift+u", true);
    expect(changed).toEqual({ ...other, "window.palette": "Mod+Shift+U" });
    expect(withKey(changed, "window.palette", "Mod+K", true)).toEqual(other);
    expect(() => withKey(other, "window.palette", "F4", true)).toThrow(
      "F4 is taken: “Show History” in Everywhere has it",
    );
    const swapped = { "window.history": "Mod+K", "window.palette": "F4" };
    expect(() => withKey(swapped, "window.palette", "Mod+K", true)).toThrow("⌘K is taken: “Show History”");
  });

  it("puts a shortcut back on its own key, unless another one has that by now", () => {
    const moved = { "session.rename": "F4", "session.done": "Mod+R" };
    expect(() => withKey(moved, "session.rename", null, true)).toThrow(
      "⌘R is taken: “Mark the session done, or not done” in Session has it",
    );
    expect(withKey(moved, "session.done", null, true)).toEqual({ "session.rename": "F4" });
  });

  it("says why a shortcut can't have a key without naming its entry in the file", () => {
    for (const [key, why] of [
      ["Mod+C", "⌘C can't be used: it is Copy in the menu"],
      ["Enter", "↵ can't be used: it means the same in every app"],
      ["Mod+Alt+.", "⌥⌘. can't be used: ⌥ makes another sign or letter of it"],
      ["Unidentified", '"Unidentified" is no key a shortcut can have'],
    ] as const)
      expect(() => withKey({}, "session.rename", key, true)).toThrow(why);
    expect(() => withKey({}, "nothing", "F4", true)).toThrow('there is no shortcut "nothing"');
  });

  it("hears keys.json saved once, after the writes settle, and not a file beside it", async () => {
    const f = file();
    const saved = vi.fn();
    const stop = watchKeyMap(f, saved, (err) => {
      throw err;
    });
    try {
      writeFileSync(join(f, "..", "settings.json"), "{}");
      writeFileSync(f, "");
      writeFileSync(f, '{"leader":","}');
      await vi.waitFor(() => expect(saved).toHaveBeenCalled());
      // Past the 200 ms the writes have to settle.
      await new Promise((r) => setTimeout(r, 300));
      expect(saved).toHaveBeenCalledOnce();
      expect(await readKeysFile(f)).toEqual({ leader: "," });
    } finally {
      stop();
    }
  });
});
