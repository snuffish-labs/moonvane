import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { Always } from "../../../src/main/settings/always.js";
import { byKeychain } from "../../../src/main/settings/sealed-file.js";

const push = { key: "push", text: "pushes of a session's own branch" };
const edit = { key: "edit", text: "file edits" };

let file = "";
beforeEach(() => {
  file = join(mkdtempSync(join(tmpdir(), "always-")), "always.json");
});

/** MoonVane started on the same profile, where `keychain` says whether there is one. */
async function started(keychain = true, isSafe = (_encrypted: Buffer) => true) {
  const errors: string[] = [];
  let changes = 0;
  const always = new Always({
    file,
    crypt: {
      encryptStringAsync: async (text) => Buffer.from(text).reverse(),
      decryptStringAsync: async (data) => ({ shouldReEncrypt: false, result: Buffer.from(data).reverse().toString() }),
    },
    canKeep: async () => keychain,
    isSafe,
    onChange: () => {
      changes += 1;
    },
    onError: (what) => errors.push(what),
  });
  await always.load();
  return { always, errors, changes: () => changes };
}

describe("what you always allow", () => {
  it("counts in its repository after a restart, and in no other", async () => {
    const first = await started();
    await Promise.all([first.always.add("/shop", [push]), first.always.add("/shop", [edit, push])]);
    expect(first.changes()).toBe(2);
    const { always } = await started();
    expect(always.msgFor({ place: "/shop", inFolder: false }).kinds).toEqual([push, edit]);
    expect(always.msgFor({ place: "/other", inFolder: false }).kinds).toEqual([]);
    expect(readFileSync(file, "utf8")).not.toContain("shop");
  });

  it("counts until you quit without a keychain, where a session could write the file itself", async () => {
    const kept = await started();
    await kept.always.add("/shop", [push]);
    const { always, errors } = await started(false);
    expect(always.msgFor({ place: "/shop", inFolder: false }).kinds).toEqual([]);
    await always.add("/shop", [edit]);
    expect(always.msgFor({ place: "/shop", inFolder: false })).toEqual({
      type: "always",
      kinds: [edit],
      untilQuit: true,
    });
    expect(errors).toEqual([]);
    expect((await started()).always.msgFor({ place: "/shop", inFolder: false }).kinds).toEqual([push]);
  });

  it("counts until you quit where a key that anybody knows encrypts, whatever the computer says of its keychain", async () => {
    const { always, errors } = await started(true, () => false);
    await always.add("/shop", [push]);
    expect(always.msgFor({ place: "/shop", inFolder: true })).toEqual({
      ...{ type: "always", kinds: [push], inFolder: true, untilQuit: true },
    });
    expect([errors, existsSync(file)]).toEqual([[], false]);
  });

  it("puts one in the place of another, but not of one you removed", async () => {
    const first = await started();
    const npm = { key: "npm", text: "npm run *" };
    await first.always.add("/shop", [push, edit]);
    await first.always.put("/shop", npm, "push");
    await first.always.put("/shop", npm);
    await first.always.put("/new", push);
    const { always } = await started();
    expect(always.all()).toEqual({ "/shop": [edit, npm], "/new": [push] });
    await expect(always.put("/shop", push, "gone")).rejects.toThrow("isn't allowed any more");
    expect(always.all()["/shop"]).toEqual([edit, npm]);
  });

  it("asks again for one you removed, after a restart too", async () => {
    const first = await started();
    await first.always.add("/shop", [push, edit]);
    await first.always.remove("/shop", "push");
    expect(first.changes()).toBe(2);
    await expect(first.always.remove("/shop", "push")).rejects.toThrow("isn't allowed any more");
    expect((await started()).always.all()).toEqual({ "/shop": [edit] });
  });

  it("reads only what the keychain encrypted, since on Linux decrypting also takes what a session can write", async () => {
    const version = (text: string, platform: NodeJS.Platform) => byKeychain(Buffer.from(text), platform);
    expect(["v11…", "v12…", "v10…", "{}"].map((text) => version(text, "linux"))).toEqual([true, true, false, false]);
    expect(version("v10…", "darwin")).toBe(true);
    await (await started()).always.add("/shop", [push]);
    // Not the check of what it encrypts now, "{}", which passes.
    const { always, errors } = await started(true, (encrypted) => encrypted.length < 3);
    expect(always.msgFor({ place: "/shop", inFolder: false }).kinds).toEqual([]);
    expect(errors).toEqual(["MoonVane can't read what you always allow"]);
  });

  it("waits for what is being written, and saves a Remove that couldn't be once you quit", async () => {
    const { always } = await started();
    void always.add("/shop", [push]);
    await always.flushed();
    expect((await started()).always.msgFor({ place: "/shop", inFolder: false }).kinds).toEqual([push]);
    mkdirSync(`${file}.moonvane.tmp`);
    await expect(always.remove("/shop", "push")).rejects.toThrow("tries again when you quit");
    expect(always.msgFor({ place: "/shop", inFolder: false }).kinds).toEqual([]);
    rmdirSync(`${file}.moonvane.tmp`);
    await always.flushed();
    expect((await started()).always.all()).toEqual({});
  });

  it.each([
    ["isn't JSON", "{"],
    ["has it in the clear", JSON.stringify({ always: { "/shop": [push] } })],
    ["doesn't decrypt to it", JSON.stringify({ always: Buffer.from("[1]").toString("base64") })],
  ])("allows nothing, says so and leaves the file when it %s", async (_what, text) => {
    writeFileSync(file, text);
    const { always, errors } = await started();
    expect(errors).toEqual(["MoonVane can't read what you always allow"]);
    expect(always.msgFor({ place: "/shop", inFolder: false }).kinds).toEqual([]);
    await always.add("/shop", [push]);
    expect(always.msgFor({ place: "/shop", inFolder: false }).kinds).toEqual([push]);
    expect(readFileSync(file, "utf8")).toBe(text);
  });

  it("says so when it can't be written, and counts until you quit", async () => {
    const { always, errors } = await started();
    mkdirSync(`${file}.moonvane.tmp`);
    await always.add("/shop", [push]);
    expect(always.msgFor({ place: "/shop", inFolder: false }).kinds).toEqual([push]);
    expect(errors).toEqual(["MoonVane couldn't keep what you always allow"]);
  });
});
