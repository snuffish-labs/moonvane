import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { writeLauncher } from "../../../src/main/windows/linux-launcher.js";

describe("MoonVane's entry in a Linux desktop", () => {
  let dataHome: string;
  let icon: string;
  let file: string;

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), "launcher-"));
    dataHome = join(dir, "share");
    icon = join(dir, "icon.png");
    file = join(dataHome, "applications", "moonvane.desktop");
    writeFileSync(icon, "mocha");
  });

  const write = (iconName: string) =>
    writeLauncher({ dataHome, command: ["/opt/electron", "/home/me/Moon $Vane"], icon, iconName });

  it("names the window's app id, a copy of the icon and the command that starts it", async () => {
    await write("dock-idle.png");
    const copy = join(dataHome, "moonvane", "dock-idle.png");
    const entry = readFileSync(file, "utf8");
    // The file's name is the app id that Electron takes from package.json.
    const { desktopName } = JSON.parse(readFileSync(join(import.meta.dirname, "../../../package.json"), "utf8"));
    expect(desktopName).toBe("moonvane.desktop");
    expect(entry).toContain("StartupWMClass=moonvane\n");
    expect(entry).toContain(`Icon=${copy}\n`);
    expect(entry).toContain('Exec="/opt/electron" "/home/me/Moon \\\\$Vane"\n');
    expect(readFileSync(copy, "utf8")).toBe("mocha");
  });

  it("follows the look you pick", async () => {
    await write("dock-idle.png");
    await write("dock-idle-latte.png");
    expect(readFileSync(file, "utf8")).toContain(`Icon=${join(dataHome, "moonvane", "dock-idle-latte.png")}\n`);
  });

  it("leaves no half-written file behind that it would take for yours", async () => {
    await write("dock-idle.png");
    expect(readdirSync(join(dataHome, "applications"))).toEqual([...["moonvane-stop-key.desktop", "moonvane.desktop"]]);
    expect(readdirSync(join(dataHome, "moonvane"))).toEqual(["dock-idle.png"]);
  });

  it("has an entry no menu shows, by which the desktop names who asks for the stop key", async () => {
    mkdirSync(join(dataHome, "applications"), { recursive: true });
    writeFileSync(file, "[Desktop Entry]\nName=Mine\n");
    await write("dock-idle.png");
    const entry = readFileSync(join(dataHome, "applications", "moonvane-stop-key.desktop"), "utf8");
    expect(entry).toContain("\nName=MoonVane\n");
    expect(entry).toContain("\nNoDisplay=true\n");
    expect(entry).toContain('\nExec="/opt/electron" ');
  });

  it("leaves an entry you wrote yourself alone", async () => {
    mkdirSync(join(dataHome, "applications"), { recursive: true });
    writeFileSync(file, "[Desktop Entry]\nName=Mine\n");
    await write("dock-idle.png");
    expect(readFileSync(file, "utf8")).toBe("[Desktop Entry]\nName=Mine\n");
    expect(existsSync(join(dataHome, "moonvane"))).toBe(false);
  });

  it("keeps your changes to its own entry once you take its line out", async () => {
    await write("dock-idle.png");
    const yours = readFileSync(file, "utf8").replace("\nX-MoonVane-Launcher=true\n", "\nTerminal=false\n");
    writeFileSync(file, yours);
    await write("dock-idle-latte.png");
    expect(readFileSync(file, "utf8")).toBe(yours);
  });
});
