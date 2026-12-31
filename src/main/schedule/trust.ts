// Whether to load a folder's own settings in scheduled runs, asked while the user is there (decision 2434): a run that
// asked for itself would stand at its card until somebody came.

import { folderSettings, loadsNothingMore, trustedAlready, trustFingerprint } from "@moonvane/core/folder-settings";
import type { ScheduleAsk, TrustAsk } from "../../shared/schedule.js";

/**
 * What to ask before `ask` is scheduled; null when nothing is left to ask. Settings that changed since the answer in
 * `ask` are asked about again. `worktreeOf` is the repository whose worktree MoonVane made the folder as.
 */
export function trustAskOf(
  { folder, trusted }: ScheduleAsk,
  worktreeOf: string | null,
  trustedFolders: Readonly<Record<string, string>>,
): TrustAsk | null {
  if (trusted === false) return null;
  const { files, hooks, mcpServers, unreadable } = folderSettings(folder);
  if (files.length === 0) return null;
  const fingerprint = trustFingerprint(folder);
  if (trusted === fingerprint) return null;
  const whose = { worktreeOf, trustFor: null, trustedBefore: null };
  if (trustedAlready(folder, whose, new Map(Object.entries(trustedFolders)), new Map(), fingerprint)) return null;
  const counts = { hooks: hooks.length, mcpServers: mcpServers.length, files: files.length };
  return { ...counts, unreadable: unreadable.length, fingerprint };
}

/**
 * The answer as a run in `at` goes by it, the schedule's folder or a new worktree of it. There a yes holds while nothing
 * is left to ask about the folder itself (`asks` is what `trustAskOf` says now), and the worktree loads nothing more.
 */
export function trustedIn(at: string, { folder, trusted }: ScheduleAsk, asks: TrustAsk | null): string | false | null {
  if (trusted === false || at === folder) return trusted ?? null;
  return asks === null && loadsNothingMore(at, folder) ? trustFingerprint(at) : null;
}
