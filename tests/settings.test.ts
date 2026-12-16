import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { changeOf, readSettings, themeSource, writeSettings } from "../src/settings.js";

const file = () => join(mkdtempSync(join(tmpdir(), "settings-")), "settings.json");

describe("Klådler's settings", () => {
  it("are the defaults before anything is saved", async () => {
    expect(await readSettings(file())).toEqual({ theme: "system" });
  });

  it("read back what was written, as JSON a person can read", async () => {
    const f = file();
    await writeSettings(f, { theme: "latte" });
    expect(readFileSync(f, "utf8")).toBe('{\n  "theme": "latte"\n}\n');
    expect(await readSettings(f)).toEqual({ theme: "latte" });
  });

  it("fill in the default for a setting the file doesn't have", async () => {
    const f = file();
    writeFileSync(f, "{}");
    expect(await readSettings(f)).toEqual({ theme: "system" });
  });

  it("refuse a file that isn't Klådler's settings", async () => {
    const f = file();
    for (const [content, error] of [
      ["{", /JSON/],
      ["[]", /is not an object/],
      ['{"theme":"dracula"}', /must be one of system, mocha, latte/],
    ] as const) {
      writeFileSync(f, content);
      await expect(readSettings(f)).rejects.toThrow(error);
    }
  });

  it("check a change from the Settings window", () => {
    expect(changeOf("theme", "mocha")).toEqual({ theme: "mocha" });
    expect(() => changeOf("theme", "dark")).toThrow(/must be one of/);
    expect(() => changeOf("__proto__", "x")).toThrow('There is no setting "__proto__"');
  });

  it("pin Electron's colour scheme for Mocha and Latte, and follow the system otherwise", () => {
    expect([themeSource("system"), themeSource("mocha"), themeSource("latte")]).toEqual(["system", "dark", "light"]);
  });
});
