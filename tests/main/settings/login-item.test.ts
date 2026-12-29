import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { setAutostart } from "../../../src/main/settings/login-item.js";

describe("launch at login on Linux", () => {
  it("writes an autostart entry that starts the app, making the folder, and removes it again", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "autostart-")), "autostart", "kladler.desktop");
    await setAutostart(file, "/home/me/Apps/100% MoonVane $1.AppImage", true);
    expect(readFileSync(file, "utf8")).toContain('Exec="/home/me/Apps/100%% MoonVane \\\\$1.AppImage"\n');
    expect(readFileSync(file, "utf8")).toMatch(/^\[Desktop Entry\]\nType=Application\n/);
    await setAutostart(file, "/x", false);
    expect(existsSync(file)).toBe(false);
    // Turning off what is already off is not an error.
    await setAutostart(file, "/x", false);
  });
});
