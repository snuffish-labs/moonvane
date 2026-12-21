import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isObject, readJsonFile, writeJsonAtomic } from "../src/json-file.js";

const folder = () => mkdtempSync(join(tmpdir(), "json-file-"));

describe("profile JSON files", () => {
  it("reads nothing from a file that isn't there yet, and what was written from one that is", async () => {
    const f = join(folder(), "a.json");
    expect(await readJsonFile(f)).toBeUndefined();
    await writeJsonAtomic(f, { a: [1, "two"] });
    expect(await readJsonFile(f)).toEqual({ a: [1, "two"] });
  });

  it("names the file when its JSON doesn't parse, and passes on any other read error", async () => {
    const dir = folder();
    writeFileSync(join(dir, "bad.json"), "{ nope");
    await expect(readJsonFile(join(dir, "bad.json"))).rejects.toThrow(`${join(dir, "bad.json")}: `);
    mkdirSync(join(dir, "folder.json"));
    await expect(readJsonFile(join(dir, "folder.json"))).rejects.toThrow("EISDIR");
  });

  it("replaces the whole file in one rename, leaving no temporary file, with the mode asked for", async () => {
    const dir = folder();
    const f = join(dir, "a.json");
    writeFileSync(f, "old", { mode: 0o644 });
    await writeJsonAtomic(f, { b: 2 }, 0o600);
    expect(readFileSync(f, "utf8")).toBe('{\n  "b": 2\n}\n');
    expect(statSync(f).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual(["a.json"]);
  });

  it("keeps the old file when the new one can't be written", async () => {
    const dir = folder();
    const f = join(dir, "a.json");
    writeFileSync(f, '{"kept":true}');
    // A folder in the temporary file's place makes the write fail before the rename.
    mkdirSync(`${f}.moonvane.tmp`);
    await expect(writeJsonAtomic(f, { kept: false })).rejects.toThrow();
    expect(await readJsonFile(f)).toEqual({ kept: true });
  });

  it("takes an object, not an array or null, as an object", () => {
    expect([{}, { a: 1 }, [], null, "x"].map(isObject)).toEqual([true, true, false, false, false]);
  });
});
