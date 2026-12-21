import { delimiter, join, sep } from "node:path";

/** One line of home's setup checks (board *First run*): whether a session can start, and how alerts arrive. */
export type SetupCheck = {
  ok: boolean;
  label: string;
  /** What to do about it, shown on hover; null when there is nothing to do. */
  detail: string | null;
  /** Settings section or search to open when clicked (e.g. "Accounts"); omitted when not actionable. */
  settingsFind?: string;
};

export type SetupFacts = {
  env: NodeJS.ProcessEnv;
  home: string;
  platform: NodeJS.Platform;
  /** A packaged build; an unpackaged one on macOS is unsigned, so its notifications fail. */
  packaged: boolean;
  exists: (path: string) => boolean;
  /** Reads the subscription token the sessions use, or throws why it can't. */
  loadToken: () => unknown;
  /** MoonVane's session host module (`@moonvane/core/dist/session/session-host.js`). */
  sessionHost: string;
  notifications: boolean;
  notificationsSupported: boolean;
  dockBadge: boolean;
};

/** The Claude Code that sessions run: MOONVANE_CLAUDE, VC_CLAUDE, ~/.local/bin/claude, then PATH. */
function claudeFound({ env, home, exists }: SetupFacts): boolean {
  const onPath = (name: string) =>
    (env.PATH ?? "").split(delimiter).some((dir) => dir !== "" && exists(join(dir, name)));
  const override = env.MOONVANE_CLAUDE ?? env.VC_CLAUDE;
  if (override) return override.includes(sep) ? exists(override) : onPath(override);
  return exists(join(home, ".local", "bin", "claude")) || onPath("claude");
}

function claudeCheck(facts: SetupFacts): SetupCheck {
  if (!claudeFound(facts)) {
    return {
      ok: false,
      label: "Claude Code not found",
      detail: "Install Claude Code (it goes in ~/.local/bin), or point MOONVANE_CLAUDE at it.",
    };
  }
  try {
    facts.loadToken();
    return { ok: true, label: "Claude Code found, signed in", detail: null };
  } catch (err) {
    return {
      ok: false,
      label: "Claude Code found, not signed in",
      detail: err instanceof Error ? err.message : String(err),
      settingsFind: "Accounts",
    };
  }
}

function alertsCheck({ platform, packaged, notifications, notificationsSupported, dockBadge }: SetupFacts): SetupCheck {
  if (platform === "darwin" && !packaged) {
    return {
      ok: false,
      label: dockBadge ? "Alerts: Dock badge (unsigned build)" : "Alerts: off (unsigned build)",
      detail: "macOS shows no notifications from an unsigned build; the Dock badge and a bounce stand in.",
    };
  }
  if (notifications && notificationsSupported) return { ok: true, label: "Alerts: notifications", detail: null };
  return {
    ok: false,
    label: "Alerts: no notifications",
    detail: notifications ? "This system can't show notifications." : "Turn them on in Settings › Needs you & alerts.",
  };
}

/** Home's three setup checks: Claude Code, the session host, and how a card that waits reaches the user. */
export function setupChecks(facts: SetupFacts): SetupCheck[] {
  const host = facts.exists(facts.sessionHost)
    ? { ok: true, label: "Session host ready", detail: null }
    : { ok: false, label: "Session host isn't built", detail: "Run npm run core:build in MoonVane's folder." };
  return [claudeCheck(facts), host, alertsCheck(facts)];
}
