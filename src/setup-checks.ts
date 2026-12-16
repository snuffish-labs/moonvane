import { delimiter, join, sep } from "node:path";

/** One line of home's setup checks (board *First run*): whether a session can start, and how alerts arrive. */
export type SetupCheck = {
  ok: boolean;
  label: string;
  /** What to do about it, shown on hover; null when there is nothing to do. */
  detail: string | null;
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
  /** vc's session host module, which every session runs. */
  vcHost: string;
  notifications: boolean;
  notificationsSupported: boolean;
  dockBadge: boolean;
};

/** The Claude Code that sessions run, found the way vc finds it: VC_CLAUDE, ~/.local/bin/claude, then PATH. */
function claudeFound({ env, home, exists }: SetupFacts): boolean {
  // A bare name is looked up on PATH, as spawn does with it.
  const onPath = (name: string) =>
    (env.PATH ?? "").split(delimiter).some((dir) => dir !== "" && exists(join(dir, name)));
  if (env.VC_CLAUDE) return env.VC_CLAUDE.includes(sep) ? exists(env.VC_CLAUDE) : onPath(env.VC_CLAUDE);
  return exists(join(home, ".local", "bin", "claude")) || onPath("claude");
}

function claudeCheck(facts: SetupFacts): SetupCheck {
  if (!claudeFound(facts)) {
    return {
      ok: false,
      label: "Claude Code not found",
      detail: "Install Claude Code (it goes in ~/.local/bin), or point VC_CLAUDE at it.",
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

/** Home's three setup checks: Claude Code, Visual Companion, and how a card that waits reaches the user. */
export function setupChecks(facts: SetupFacts): SetupCheck[] {
  const vc = facts.exists(facts.vcHost)
    ? { ok: true, label: "Visual Companion ready", detail: null }
    : { ok: false, label: "Visual Companion isn't built", detail: "Run npm run vc:build in Klådler's folder." };
  return [claudeCheck(facts), vc, alertsCheck(facts)];
}
