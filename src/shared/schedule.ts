// Sessions that start on a schedule (plan LD9): what the window and main tell each other of them, and when each is next.

import type { PermissionMode, ProviderId } from "@moonvane/core/protocol";

/** Once, `at` ms since the epoch, or at `time` ("08:00", the computer's own) on some days of the week, 0 for Sunday. */
export type When = { at: number } | { days: number[]; time: string };

/** What the user schedules: the message, and what the session starts with. */
export type ScheduleAsk = {
  message: string;
  folder: string;
  /** The folders it works in too. */
  folders: string[];
  /** Null: the mode the user's settings have now. Those can change, so main keeps which one that was. */
  mode: PermissionMode | null;
  /** Null: the user's own, as of each run. */
  model: string | null;
  /** Which AI provider runs the scheduled session; absent follows Settings › Accounts' default provider. */
  provider?: ProviderId;
  /** Each run starts in a new worktree of the folder. */
  worktree: boolean;
  /**
   * Whether its runs load the folder's own settings: the fingerprint of those you trusted, false for your user settings
   * only. Absent where there were none to ask about, or you trusted them for good.
   */
  trusted?: string | false;
  when: When;
};

/** What trusting the folder's settings would load, asked before a session in it is scheduled. */
export type TrustAsk = {
  hooks: number;
  mcpServers: number;
  files: number;
  /** Files that couldn't be read, which Claude Code may still load. */
  unreadable: number;
  fingerprint: string;
};

export type Schedule = ScheduleAsk & {
  id: string;
  mode: PermissionMode;
  /** When it runs next, in ms since the epoch: a time that has passed was missed, or waits for the usage limit. Null once it has no more. */
  next: number | null;
  /** Why its last run couldn't start. */
  error?: string;
  /** The last time that passed since its last run began, while that wasn't over: it isn't made up for. */
  skipped?: Skipped;
  /** How many of its runs went to History as a next one started; absent for none. */
  earlier?: number;
};

/** What a schedule and each run of it are called: the first line of the message. */
export const calledAfter = (message: string): string => message.trim().split("\n", 1)[0]?.trim() ?? "";

/** `waited`: the run before it waited for the user, and didn't work. */
export type Skipped = { at: number; waited: boolean };

/**
 * `untilQuit`: they can't be kept on this computer, so they go when MoonVane quits. `limitOpens`: when the plan's usage
 * limit resets, in ms since the epoch, while it is full; those that are due wait for that. `goes`: what the last run of
 * each does that isn't over, by the schedule's id. Run now can't start another until it is.
 */
export type Schedules = { list: Schedule[]; untilQuit?: true; limitOpens?: number; goes?: Record<string, RunGoes> };

/** What a run that isn't over does: it works, or waits for the user. */
export type RunGoes = "works" | "waits";

/** The first time after `after` that `when` names; null for none. */
export function nextOf(when: When, after: number): number | null {
  if ("at" in when) return when.at > after ? when.at : null;
  const [hours = 0, minutes = 0] = when.time.split(":").map(Number);
  const from = new Date(after);
  // A week on is the same day again, for one whose time has passed today.
  for (let day = 0; day <= 7; day++) {
    const on = new Date(from.getFullYear(), from.getMonth(), from.getDate() + day, hours, minutes);
    if (on.getTime() > after && when.days.includes(on.getDay())) return on.getTime();
  }
  return null;
}
