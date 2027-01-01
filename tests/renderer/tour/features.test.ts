import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { chipsNow } from "../../../src/renderer/bound-keys.js";
import { type PaletteContext, paletteItems } from "../../../src/renderer/palette/items.js";
import { SECTIONS } from "../../../src/renderer/settings/sections.js";
import { shortcutGroups } from "../../../src/renderer/shortcuts/shortcut-groups.js";
import { type Claims, written } from "../../../src/renderer/tour/features/feature.js";
import { FEATURE_GROUPS } from "../../../src/renderer/tour/features/index.js";
import { UNCLAIMED } from "../../../src/renderer/tour/features/unclaimed.js";
import { USES } from "../../../src/renderer/tour/uses.js";
import { START } from "../../../src/renderer/window/route.js";
import { lineCommands } from "../../../src/renderer/window/Window.js";
import { DEFAULT_KEYS, type ShortcutId } from "../../../src/shared/default-keys.js";
import { keyText } from "../../../src/shared/key-map.js";
import { TABS } from "../../../src/shared/shortcut-list.js";

const features = FEATURE_GROUPS.flatMap((g) => g.features);

/** Every command the palette can have: with a session shown, on a Mac. */
function paletteCommands(): string[] {
  const act = vi.fn();
  const context: PaletteContext = {
    ...{ mac: true, queue: [], sessions: [], numbered: [], visited: [], records: [], session: "s1", reviewable: true },
    ...{ inbox: { state: "signed-out" }, work: { state: "signed-out" }, sessionName: String },
    ...{
      openPull: act,
      startPull: act,
      openItem: act,
      startItem: act,
      reopen: act,
      openDecision: act,
      openCard: act,
      go: act,
    },
    ...{
      maximize: act,
      newSession: act,
      clear: act,
      next: act,
      step: act,
      review: act,
      app: act,
      templates: act,
      shell: act,
      shortcuts: act,
      feedback: act,
      theme: act,
      zoom: act,
      settings: act,
      tour: act,
      setup: act,
      vimKeys: true,
    },
  };
  return paletteItems(context)
    .filter((i) => i.group === "Commands")
    .map((i) => i.id.replace("command-", ""));
}

/** Every command the command line can have: with an ordinary session shown. */
function commandLine(): string[] {
  const props = { session: "s1", rows: [], over: null, pull: false, coordinator: false };
  return lineCommands(props as unknown as Parameters<typeof lineCommands>[0], chipsNow(true)).map((c) => c.name);
}

/** What the app has, by the claim that names it. */
const APP: Record<keyof Claims, string[]> = {
  shortcuts: shortcutGroups(true, DEFAULT_KEYS).flatMap((g) => g.rows.map((r) => `${g.title}: ${r.name}`)),
  commands: paletteCommands(),
  // A section with no rows, such as Permissions, is one thing to know about.
  settings: SECTIONS.flatMap((s) => {
    const rows = s.groups.flatMap((g) => g.rows.map((r) => r.key));
    return rows.length > 0 ? rows : [s.id];
  }),
  line: commandLine(),
  views: Object.keys(START).filter((key) => key !== "view"),
};

const claimsOf = (kind: keyof Claims): string[] => [...features, ...UNCLAIMED].flatMap((f) => f[kind] ?? []);

describe("the Tour's list of features", () => {
  it.each(Object.keys(APP) as (keyof Claims)[])("has every one of the app's %s in one feature", (kind) => {
    const claims = claimsOf(kind);
    expect(
      APP[kind].filter((name) => !claims.includes(name)),
      "Give each of these a feature in src/renderer/tour/features, or a reason in unclaimed.ts",
    ).toEqual([]);
    expect(
      claims.filter((name) => !APP[kind].includes(name)),
      "The app no longer has these",
    ).toEqual([]);
    expect(
      claims.filter((name, i) => claims.indexOf(name) !== i),
      "Two features claim these",
    ).toEqual([]);
  });

  it("has sixteen groups, each feature with an id of its own, a name, a sentence and a way in", () => {
    expect(FEATURE_GROUPS).toHaveLength(16);
    const ids = features.map((f) => f.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(ids.filter((id) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))).toEqual([]);
    expect(features.filter((f) => !f.name.trim()).map((f) => f.id)).toEqual([]);
    for (const text of ["does", "wayIn", "needs", "noDemonstration"] as const)
      expect(features.filter((f) => f[text] !== undefined && !/\S\.$/.test(f[text])).map((f) => f.id)).toEqual([]);
  });

  it("says why there is no demonstration, and has no place to open, for what is outside the window", () => {
    const outside = FEATURE_GROUPS.at(-1)?.features ?? [];
    expect(outside).toHaveLength(9);
    for (const f of outside) expect(f).toMatchObject({ noDemonstration: expect.stringMatching(/\.$/) });
    expect(features.filter((f) => !f.place)).toEqual(outside);
  });

  it("writes the keys of this computer, and the ones you bound", () => {
    const text = "⌘1 · ⌥↵ · {leader} {space.pulls} · {window.pulls} · {queue.skip}";
    // The key that stops Claude in another app is another one on Linux.
    expect(written("⌃⌥⎋ stops Claude", true, DEFAULT_KEYS)).toBe("⌃⌥⎋ stops Claude");
    expect(written("⌃⌥⎋ stops Claude", false, DEFAULT_KEYS)).toBe("Ctrl+Alt+. stops Claude");
    expect(written(text, true, DEFAULT_KEYS)).toBe("⌘1 · ⌥↵ · Space P · ⇧⌘P · S");
    const yours = { ...DEFAULT_KEYS, leader: ",", "window.pulls": "Mod+Alt+K", "queue.skip": "%" };
    expect(written(text, false, yours)).toBe("Ctrl1 · Alt↵ · , P · CtrlAltK · %");
  });

  it("names a key that can change by its shortcut, so a text and a demonstration never have an old one", () => {
    const said = features.map((f) => {
      const { name, does, wayIn, keys = "", needs = "", noDemonstration = "", demonstration } = f;
      const steps = demonstration?.steps ?? [];
      // In one line, since a step can end on {leader} W and the next press what follows it.
      const presses = steps.flatMap((s) => s.does.flatMap((d) => ("press" in d ? [d.press] : []))).join(" ");
      const uses = (USES[f.id] ?? []).flatMap((u) => ("press" in u ? [u.press] : []));
      return {
        f,
        texts: [name, does, wayIn, needs, noDemonstration, ...steps.map((s) => s.says)],
        keys: [keys, presses, ...uses],
      };
    });
    const ids = Object.keys(DEFAULT_KEYS);
    const named = said.flatMap(({ texts, keys }) => [...texts, ...keys].flatMap((t) => [...t.matchAll(/\{(.*?)\}/g)]));
    expect(named.length).toBeGreaterThan(300);
    expect(named.map(([, id = ""]) => id).filter((id) => !ids.includes(id))).toEqual([]);

    const first = (id: string) => keyText(DEFAULT_KEYS[id as ShortcutId], true);
    const isOld = (key: string) => /[⌥⇧⌘]/.test(key) && ids.some((id) => first(id) === key);
    const claimed = (f: (typeof features)[number]) =>
      TABS.flatMap((t) => t.rows.filter((r) => r.id && f.shortcuts?.some((c) => c === `${t.title}: ${r.name}`))).map(
        (r) => first(r.id ?? ""),
      );
    // The second of two keys, as in "] C", is no shortcut of its own.
    const alone = (keys: string) =>
      keys.split(" · ").flatMap((k) => k.replace(/\{leader\} W.*|[\][ZGW] \S+/g, "").split(/[ ,]+/));
    const old = said.flatMap(({ f, texts, keys }) =>
      [
        ...texts.flatMap((t) => (t.match(/[⌥⇧⌘]+(F\d+|[^\s,.)])/g) ?? []).filter(isOld)),
        ...keys.flatMap((k) => alone(k).filter((one) => isOld(one) || claimed(f).includes(one))),
      ].map((key) => `${f.id}: ${key}`),
    );
    expect(old).toEqual([]);
  });

  it("has files that play the demonstrations of each group with some, as on a Mac and as on Linux", () => {
    const groups = readdirSync("src/renderer/tour/features").filter((name) =>
      readFileSync(`src/renderer/tour/features/${name}`, "utf8").includes("    demonstration: "),
    );
    expect(groups.length).toBeGreaterThan(0);
    const files = readdirSync("tests/visual").filter((name) => name.startsWith("demonstrations-"));
    const plays = files.map((name) => readFileSync(`tests/visual/${name}`, "utf8"));
    const unplayed = groups.flatMap((name) => {
      const its = plays.filter((text) => text.includes(`/tour/features/${name.replace(".ts", ".js")}"`));
      // A file plays both, or only the one it names.
      return ["Mac", "Linux"]
        .filter((on) => !its.some((text) => new RegExp(`^playsAll\\(\\w+(, "${on}")?\\);$`, "m").test(text)))
        .map((on) => `${name} on ${on}`);
    });
    expect(unplayed).toEqual([]);
  });
});
