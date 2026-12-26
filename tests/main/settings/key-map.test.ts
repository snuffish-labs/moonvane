import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { readKeyMap, rebind, watchKeyMap } from "../../../src/main/settings/key-map.js";
import { shortcutGroups } from "../../../src/renderer/shortcuts/shortcut-groups.js";
import { DEFAULT_KEY_MAP } from "../../../src/shared/key-map.js";

const file = (content?: string) => {
  const f = join(mkdtempSync(join(tmpdir(), "kladler-keys-")), "keys.json");
  if (content !== undefined) writeFileSync(f, content);
  return f;
};

describe("the key map", () => {
  it("binds Space, f and : until keys.json says otherwise, and keeps the default for a key it leaves out", async () => {
    expect(await readKeyMap(file())).toEqual(DEFAULT_KEY_MAP);
    expect(await readKeyMap(file('{"leader":",","command":";"}'))).toEqual({ leader: ",", hints: "f", command: ";" });
  });

  it("refuses a key the window or vc already has, or another entry's, and says what holds it", async () => {
    for (const [content, error] of [
      ['{"leader":"j"}', /j can't start the leader: J \/ K, which move through lists and cards has it/],
      ['{"hints":"Z"}', /Z can't start hints: Review's zc \/ zo \(fold or open a change\) and ⇧Z \(zen mode\) has it/],
      ['{"hints":"o"}', /o can't start hints: Needs you's O/],
      ['{"command":"F"}', /f can't start hints: the command line has it/],
      ['{"leader":"ab"}', /"leader" must be Space or one key, not "ab"/],
      ['{"leader":" "}', /"leader" must be Space or one key/],
      ['{"space":","}', /there is no key "space" to rebind/],
      ["[]", /is not an object/],
    ] as const) {
      await expect(readKeyMap(file(content))).rejects.toThrow(error);
    }
  });

  it("rebinds one key from Settings, and refuses one that is held, saying by what", () => {
    expect(rebind(DEFAULT_KEY_MAP, "leaderKey", ",")).toEqual({ ...DEFAULT_KEY_MAP, leader: "," });
    expect(() => rebind(DEFAULT_KEY_MAP, "commandKey", "Space")).toThrow(
      "Space can't start the leader: the command line has it",
    );
    expect(() => rebind(DEFAULT_KEY_MAP, "hintKey", "l")).toThrow(/^l can't start hints: h and l between panes/);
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
      expect(await readKeyMap(f)).toEqual({ ...DEFAULT_KEY_MAP, leader: "," });
    } finally {
      stop();
    }
  });

  it("puts the keys as bound in the shortcuts sheet", () => {
    const everywhere = shortcutGroups(true, [], { leader: ",", hints: "t", command: ";" })[0]?.rows ?? [];
    expect(everywhere.slice(-3).map((r) => r.keys)).toEqual([",", "T", ";"]);
  });
});
