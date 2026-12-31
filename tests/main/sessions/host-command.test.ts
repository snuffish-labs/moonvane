import { describe, expect, it } from "vitest";
import { hostCommand, hostSocketOf } from "../../../src/main/sessions/host-command.js";

const SOCKET = "/home/me/.config/moonvane/session-hosts/h-a/s";

describe("hostCommand", () => {
  it("runs MoonVane once more, which then knows where to listen", () => {
    const linux = { platform: "linux", execPath: "/repo/electron", env: {} } as const;
    const { file, args } = hostCommand(SOCKET, "/repo", linux);
    expect([file, args[0]]).toEqual(["/repo/electron", "/repo"]);
    expect(hostSocketOf([file, ...args])).toBe(SOCKET);
    // A Mac has no such switch: its app is a window server's client either way.
    expect(args).toContain("--ozone-platform=headless");
    expect(hostCommand(SOCKET, "/repo", { ...linux, platform: "darwin" }).args).not.toContain(
      "--ozone-platform=headless",
    );
  });

  it("runs the AppImage itself, whose files outlive this MoonVane's", () => {
    const mounted = {
      platform: "linux",
      execPath: "/tmp/.mount_x/moonvane",
      env: { APPIMAGE: "/apps/MoonVane" },
    } as const;
    const { file, args } = hostCommand(SOCKET, null, mounted);
    expect([file, args[0]]).toEqual(["/apps/MoonVane", `--session-host=${SOCKET}`]);
  });
});

it("is MoonVane itself without the switch", () => {
  expect(hostSocketOf(["/repo/electron", "/repo", "--dir", "/project"])).toBeNull();
});
