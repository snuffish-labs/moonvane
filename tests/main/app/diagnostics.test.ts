import { describe, expect, it } from "vitest";
import { diagnostics } from "../../../src/main/app/diagnostics.js";

const versions = { app: "0.1.0", electron: "45.0.0", chrome: "140.0", node: "22.20.0", os: "linux x64 6.8.0" };

describe("diagnostics", () => {
  it("lists the versions, each session with how it ended and why, and the logs folder", () => {
    const text = diagnostics(
      versions,
      [
        { id: "1", cwd: "/work/a", state: "running", startedAt: 1 },
        { id: "2", cwd: "/work/b", state: "stopped", startedAt: 1, exitCode: 134, error: "out of memory\nat x" },
      ],
      ["  no readings yet"],
      "/home/me/.config/moonvane/logs",
      "",
    );
    expect(text).toContain("MoonVane 0.1.0\nElectron 45.0.0, Chrome 140.0, Node 22.20.0\nlinux x64 6.8.0\n");
    expect(text).toContain(
      "  1 running in /work/a\n  2 stopped in /work/b, exit code 134\n    out of memory\n    at x\n",
    );
    expect(text).toContain("Performance:\n  no readings yet\n");
    expect(text).toContain("Logs: /home/me/.config/moonvane/logs");
  });

  it("says when no session is open", () => {
    expect(diagnostics(versions, [], [], "/logs", "")).toContain("Sessions:\n  none\n");
  });

  it("ends with the last 60 lines of main's log", () => {
    const log = `${Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n")}\n`;
    const text = diagnostics(versions, [], [], "/logs", log);
    expect(text).toContain("The last 60 lines of main.log:\nline 41\n");
    expect(text).not.toContain("line 40\n");
    expect(text.trimEnd().endsWith("line 100")).toBe(true);
  });
});
