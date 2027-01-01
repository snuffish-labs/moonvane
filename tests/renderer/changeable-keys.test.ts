// A shortcut that can change must act and show from the key map alone (decision 1997), never from a key in the code.
import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_KEYS, type ShortcutId } from "../../src/shared/default-keys.js";
import { keyText } from "../../src/shared/key-map.js";

const read = (glob: string) => globSync(glob).map((path) => ({ path, text: readFileSync(path, "utf8") }));
const ids = Object.keys(DEFAULT_KEYS) as ShortcutId[];

/** The fixed keys of a sheet, a menu or a list that are also a shortcut's key somewhere else, by file. */
const FIXED: Record<string, readonly string[]> = {
  "src/renderer/window/QuitView.tsx": ["D"],
  "src/renderer/window/Window.tsx": ["W", "V", "S", "T"],
  "src/renderer/session-menu/RunPhase.tsx": ["N", "O"],
  "src/renderer/home/WhereItems.tsx": ["N", "O", "P"],
  "src/renderer/history/HistoryView.tsx": ["/", "L"],
  "src/renderer/library/LibraryView.tsx": ["H", "L"],
  "src/renderer/pulls/PullsView.tsx": ["L"],
  "src/renderer/pulls/PostSheet.tsx": ["S"],
  "src/renderer/pulls/YourPull.tsx": ["N"],
  "src/renderer/pulls/YourPushes.tsx": ["F", "T"],
  "src/renderer/devops/DevOpsView.tsx": ["L"],
  "src/renderer/devops/OldRow.tsx": ["B", "X"],
  "src/renderer/devops/Outbox.tsx": ["O", "E"],
  "src/renderer/devops/StandUpSheet.tsx": ["C"],
  "src/renderer/devops/item/SubIssues.tsx": ["N"],
  "src/renderer/markdown/SelectionMenu.tsx": ["⌘K"],
  "src/renderer/performance/PerformanceView.tsx": ["H"],
  "src/renderer/help/use-help-keys.ts": ["G"],
  "src/renderer/help/Mark.tsx": ["G"],
  "src/renderer/cloud/CloudAsks.tsx": ["I", "O"],
};

describe("each shortcut that can change", () => {
  it("has a test that changes it", () => {
    const tests = read("tests/**/*.test.{ts,tsx}").filter(({ text }) => /\bbindKeys\(/.test(text));
    const main = readFileSync("tests/main/windows/main-windows.test.ts", "utf8");
    const all = [main, ...tests.map(({ text }) => text)].join("\n");
    // A plain word needs no quotes as a table's key.
    const names = (id: string) => (id.includes(".") ? `"${id}"` : `${id}:`);
    expect(ids.filter((id) => !all.includes(names(id)))).toEqual([]);
  });

  it("never has its key written in a chip by hand", () => {
    // The example answers to no key and the gallery shows components, so both draw what they like.
    const views = read("src/{renderer,ui}/**/*.{ts,tsx}").filter(({ path }) => !/\/(tour|gallery)\//.test(path));
    // After Space every letter means something, and only Space's own panel shows them.
    const shown = ids.filter((id) => !id.startsWith("space."));
    const keys = new Map<string, ShortcutId>(shown.map((id) => [keyText(DEFAULT_KEYS[id], true), id]));
    const byHand = views.flatMap(({ path, text }) =>
      [...text.matchAll(/\bmodKey\([\w.()]+, "(.)"(, true)?\)|\b(?:kbd|keys)(?:=|: )"([^"]+)"|\[\["([^"]+)"/g)].flatMap(
        (chip) => {
          const [, last, shift, one, hint] = chip;
          const key = one ?? hint ?? `${shift ? "⇧" : ""}⌘${last}`;
          const id = keys.get(key);
          return id && !FIXED[path]?.includes(key) ? [`${path}: ${key} is ${id}`] : [];
        },
      ),
    );
    expect(byHand).toEqual([]);
  });
});
