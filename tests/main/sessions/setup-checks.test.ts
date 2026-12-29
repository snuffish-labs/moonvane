import { describe, expect, it } from "vitest";
import { type SetupFacts, setupChecks } from "../../../src/main/sessions/setup-checks.js";

const facts = (
  over: Partial<SetupFacts> = {},
  files: string[] = ["/home/me/.local/bin/claude", "/core/session-host.js"],
) => ({
  env: { PATH: "/usr/bin:/bin" },
  home: "/home/me",
  platform: "linux" as const,
  packaged: true,
  exists: (path: string) => files.includes(path),
  signIn: () => ({ token: "token" }),
  sessionHost: "/core/session-host.js",
  notifications: true,
  notificationsSupported: true,
  dockBadge: true,
  ...over,
});

const labels = (f: SetupFacts) => setupChecks(f).map((c) => `${c.ok ? "✓" : "○"} ${c.label}`);

describe("home's setup checks", () => {
  it("ticks all three when Claude Code is signed in, the session host is built and notifications work", () => {
    expect(labels(facts())).toEqual([
      "✓ Claude Code found, signed in",
      "✓ Session host ready",
      "✓ Alerts: notifications",
    ]);
  });

  it("finds Claude Code on PATH or in Homebrew's folder, or only where VC_CLAUDE points", () => {
    expect(labels(facts({}, ["/opt/homebrew/bin/claude"]))[0]).toBe("✓ Claude Code found, signed in");
    expect(labels(facts({}, ["/bin/claude"]))[0]).toBe("✓ Claude Code found, signed in");
    expect(labels(facts({ env: { VC_CLAUDE: "/opt/claude" } }))[0]).toBe("○ Claude Code not found");
    expect(
      labels(facts({ env: { VC_CLAUDE: "claude-beta", PATH: "/usr/local/bin" } }, ["/usr/local/bin/claude-beta"]))[0],
    ).toBe("✓ Claude Code found, signed in");
  });

  it("doesn't say that Claude Code's own login works, which only Claude Code knows", () => {
    const own = facts({ signIn: () => ({ noProfiles: "/empty" }) });
    expect(labels(own)[0]).toBe("✓ Claude Code found, on its own login");
  });

  it("says why Claude Code isn't signed in", () => {
    const [claude] = setupChecks(
      facts({
        signIn: () => {
          throw new Error("Token file ~/.claude/settings.api-key.json not found.");
        },
      }),
    );
    expect(claude).toEqual({
      ok: false,
      label: "Claude Code found, not signed in",
      detail: "Token file ~/.claude/settings.api-key.json not found.",
      settingsFind: "Accounts",
    });
  });

  it("says when the session host isn't built", () => {
    expect(labels(facts({}, ["/home/me/.local/bin/claude"]))[1]).toBe("○ Session host isn't built");
  });

  it("names the Dock badge on an unsigned Mac build, where notifications fail", () => {
    expect(labels(facts({ platform: "darwin", packaged: false }))[2]).toBe("○ Alerts: Dock badge (unsigned build)");
    expect(labels(facts({ platform: "darwin", packaged: false, dockBadge: false }))[2]).toBe(
      "○ Alerts: off (unsigned build)",
    );
    expect(labels(facts({ platform: "darwin" }))[2]).toBe("✓ Alerts: notifications");
  });

  it("points at Settings when notifications are off", () => {
    const alerts = setupChecks(facts({ notifications: false }))[2];
    expect(alerts?.detail).toBe("Turn them on in Settings › Needs you & alerts.");
  });
});
