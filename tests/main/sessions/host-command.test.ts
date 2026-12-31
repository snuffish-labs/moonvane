import { expect, it } from "vitest";
import { hostArgs, hostSocketOf } from "../../../src/main/sessions/host-command.js";

it("tells MoonVane that it is the session host, and where to listen", () => {
  expect(hostSocketOf(["/repo/electron", ...hostArgs("/tmp/moonvane-a/s", "/repo")])).toBe("/tmp/moonvane-a/s");
  expect(hostSocketOf(["/repo/electron", "/repo", "--dir", "/project"])).toBeNull();
});

it("names the repository only when that is what runs, and the headless display only on Linux", () => {
  expect(hostArgs("/s", "/repo", "linux").slice(0, 3)).toEqual([
    "/repo",
    "--session-host=/s",
    "--ozone-platform=headless",
  ]);
  expect(hostArgs("/s", null, "darwin")).not.toContain("--ozone-platform=headless");
  expect(hostArgs("/s", null, "darwin")[0]).toBe("--session-host=/s");
});
