import { mkdirSync, mkdtempSync, statSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { namedImage } from "../../../src/main/sessions/named-image.js";

const PNG = Buffer.from("\x89PNG\r\n\x1a\n and the rest", "latin1");
const JPEG = Buffer.from("\xff\xd8\xff\xe0 and the rest", "latin1");

/** A session's folder, one beside it and a home, each empty. */
function folders() {
  const base = mkdtempSync(join(tmpdir(), "moonvane-named-image-"));
  const [folder, beside, home] = ["repo", "shots", "home"].map((name) => join(base, name)) as [string, string, string];
  for (const dir of [folder, beside, home]) mkdirSync(dir);
  return { folder, beside, home };
}

describe("namedImage", () => {
  it("reads an image outside the session's folder by its absolute path, with when it was changed", async () => {
    const { folder, beside, home } = folders();
    const file = join(beside, "calculator.png");
    writeFileSync(file, PNG);
    expect(await namedImage(folder, file, home)).toEqual({
      file,
      src: `data:image/png;base64,${PNG.toString("base64")}`,
      changedAt: statSync(file).mtimeMs,
    });
  });

  it("finds a path from ~ at home, and any other in the session's folder", async () => {
    const { folder, home } = folders();
    writeFileSync(join(home, "a.png"), PNG);
    writeFileSync(join(folder, "a.png"), JPEG);
    expect((await namedImage(folder, "~/a.png", home)).file).toBe(join(home, "a.png"));
    expect((await namedImage(folder, "a.png", home)).file).toBe(join(folder, "a.png"));
  });

  it("goes by what is in the file, not by its name", async () => {
    const { folder, home } = folders();
    writeFileSync(join(folder, "really-a-jpeg.png"), JPEG);
    writeFileSync(join(folder, "keys.png"), "SECRET=1");
    expect((await namedImage(folder, "really-a-jpeg.png", home)).src).toMatch(/^data:image\/jpeg;/);
    await expect(namedImage(folder, "keys.png", home)).rejects.toThrow("keys.png isn't a PNG, JPEG, GIF or WebP");
  });

  it("says why it can't show one that is gone, a folder or too large", async () => {
    const { folder, home } = folders();
    mkdirSync(join(folder, "folder.png"));
    writeFileSync(join(folder, "large.png"), PNG);
    truncateSync(join(folder, "large.png"), 20_000_001);
    await expect(namedImage(folder, "gone.png", home)).rejects.toThrow("gone.png isn't there");
    await expect(namedImage(folder, "folder.png", home)).rejects.toThrow("folder.png isn't a file");
    await expect(namedImage(folder, "large.png", home)).rejects.toThrow("large.png is larger than 20 MB");
  });

  it("keeps a relative path in the session's folder, through links too", async () => {
    const { folder, beside, home } = folders();
    writeFileSync(join(beside, "a.png"), PNG);
    symlinkSync(join(beside, "a.png"), join(folder, "link.png"));
    for (const path of ["../shots/a.png", "link.png"])
      await expect(namedImage(folder, path, home)).rejects.toThrow("isn't a file in");
  });
});
