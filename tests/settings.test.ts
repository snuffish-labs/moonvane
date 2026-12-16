import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { changeOf, DEFAULT_SETTINGS, readSettings, themeSource, writeSettings } from "../src/settings.js";

const file = () => join(mkdtempSync(join(tmpdir(), "settings-")), "settings.json");

describe("Klådler's settings", () => {
  it("are the defaults before anything is saved", async () => {
    expect(await readSettings(file())).toEqual(DEFAULT_SETTINGS);
  });

  it("read back what was written, as JSON a person can read", async () => {
    const f = file();
    const saved = {
      ...DEFAULT_SETTINGS,
      theme: "latte" as const,
      trustedFolders: { "/work/a": "ab12" },
      systemJump: false,
      usageWarning: null,
    };
    await writeSettings(f, saved);
    expect(readFileSync(f, "utf8")).toBe(
      '{\n  "theme": "latte",\n  "trustedFolders": {\n    "/work/a": "ab12"\n  },\n  "systemJump": false,\n  "notifications": true,\n  "dockBadge": true,\n  "statusRing": true,\n  "usageWarning": null\n}\n',
    );
    expect(await readSettings(f)).toEqual(saved);
  });

  it("fill in the default for a setting the file doesn't have", async () => {
    const f = file();
    writeFileSync(f, "{}");
    expect(await readSettings(f)).toEqual(DEFAULT_SETTINGS);
  });

  it("refuse a file that isn't Klådler's settings", async () => {
    const f = file();
    for (const [content, error] of [
      ["{", /JSON/],
      ["[]", /is not an object/],
      ['{"theme":"dracula"}', /must be one of system, mocha, latte/],
      ['{"trustedFolders":{"/a":true}}', /"trustedFolders" is not a map of folder to fingerprint/],
      ['{"usageWarning":75}', /usage warning must be off or one of 50, 80, 90%/],
      ['{"systemJump":"yes"}', /"systemJump" is not true or false/],
      ['{"statusRing":0}', /"statusRing" is not true or false/],
    ] as const) {
      writeFileSync(f, content);
      await expect(readSettings(f)).rejects.toThrow(error);
    }
  });

  it("check a change from the Settings window", () => {
    const now = { ...DEFAULT_SETTINGS, trustedFolders: { "/work/a": "ab", "/work/b": "cd" } };
    expect(changeOf("theme", "mocha", now)).toEqual({ theme: "mocha" });
    expect(() => changeOf("theme", "dark", now)).toThrow(/must be one of/);
    expect(changeOf("usageWarning", "90", now)).toEqual({ usageWarning: 90 });
    expect(changeOf("usageWarning", "off", now)).toEqual({ usageWarning: null });
    expect(() => changeOf("usageWarning", "75", now)).toThrow(/usage warning must be off or one of/);
    expect(changeOf("systemJump", "off", now)).toEqual({ systemJump: false });
    expect(changeOf("systemJump", "on", now)).toEqual({ systemJump: true });
    expect(() => changeOf("systemJump", false, now)).toThrow("systemJump must be on or off, not false");
    expect(changeOf("notifications", "off", now)).toEqual({ notifications: false });
    expect(changeOf("dockBadge", "off", now)).toEqual({ dockBadge: false });
    expect(changeOf("statusRing", "on", now)).toEqual({ statusRing: true });
    expect(() => changeOf("__proto__", "x", now)).toThrow('There is no setting "__proto__"');
    // Only a trust card adds a trusted folder; the window can only forget one.
    expect(() => changeOf("trustedFolders", {}, now)).toThrow('There is no setting "trustedFolders"');
    expect(changeOf("forgetFolder", "/work/a", now)).toEqual({ trustedFolders: { "/work/b": "cd" } });
    expect(() => changeOf("forgetFolder", "/work/c", now)).toThrow("/work/c is not a remembered folder");
  });

  it("pin Electron's colour scheme for Mocha and Latte, and follow the system otherwise", () => {
    expect([themeSource("system"), themeSource("mocha"), themeSource("latte")]).toEqual(["system", "dark", "light"]);
  });
});
