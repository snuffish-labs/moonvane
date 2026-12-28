// `npm run docs:screenshots` (plan D6c): copies the build's shots that `npm run compare` takes with each board's
// example data, and the Settings window's shots that its visual test takes, into the user guide, so the guide's
// pictures come from the build and can be made again after a change.

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * The guide's pictures, from the shot under dist/screenshots that shows the view: Mocha for dark mode, Latte for light.
 * The main window's come from the board whose example data shows it, Settings' from its own visual test.
 */
const SHOTS = {
  "home.png": "compare/build/New-session-mocha.png",
  "home-latte.png": "compare/build/New-session-latte.png",
  "tour.png": "compare/build/TR-play-mocha.png",
  "tour-latte.png": "compare/build/TR-play-latte.png",
  "tour-marks.png": "compare/build/TR-marks-mocha.png",
  "tour-marks-latte.png": "compare/build/TR-marks-latte.png",
  "worktree.png": "compare/build/WT-on-mocha.png",
  "worktree-latte.png": "compare/build/WT-on-latte.png",
  "cloud-new.png": "compare/build/CL-new-mocha.png",
  "cloud-new-latte.png": "compare/build/CL-new-latte.png",
  "cloud-rows.png": "compare/build/CL-rows-mocha.png",
  "cloud-rows-latte.png": "compare/build/CL-rows-latte.png",
  "cloud-done.png": "compare/build/CL-done-mocha.png",
  "cloud-done-latte.png": "compare/build/CL-done-latte.png",
  "cloud-asks.png": "compare/build/CL-asks-mocha.png",
  "cloud-asks-latte.png": "compare/build/CL-asks-latte.png",
  "cloud-home.png": "compare/build/CL-home-mocha.png",
  "cloud-home-latte.png": "compare/build/CL-home-latte.png",
  "needs-you.png": "compare/build/C-queue-mocha.png",
  "needs-you-latte.png": "compare/build/C-queue-latte.png",
  "needs-you-asked.png": "compare/build/AW-asked-mocha.png",
  "needs-you-asked-latte.png": "compare/build/AW-asked-latte.png",
  "chat.png": "compare/build/CT-open-mocha.png",
  "chat-latte.png": "compare/build/CT-open-latte.png",
  "checklist.png": "compare/build/CK-working-mocha.png",
  "checklist-latte.png": "compare/build/CK-working-latte.png",
  "subagents.png": "compare/build/SG-agents-mocha.png",
  "subagents-latte.png": "compare/build/SG-agents-latte.png",
  "subagent.png": "compare/build/SG-open-mocha.png",
  "subagent-latte.png": "compare/build/SG-open-latte.png",
  "mcp-servers.png": "compare/build/MC-list-mocha.png",
  "mcp-servers-latte.png": "compare/build/MC-list-latte.png",
  "review.png": "compare/build/V-Review-mocha.png",
  "review-latte.png": "compare/build/V-Review-latte.png",
  "ask-in-review.png": "compare/build/AQ-answer-mocha.png",
  "ask-in-review-latte.png": "compare/build/AQ-answer-latte.png",
  "find.png": "compare/build/FN-diff-mocha.png",
  "find-latte.png": "compare/build/FN-diff-latte.png",
  "pr-inbox.png": "compare/build/PL-list-mocha.png",
  "pr-inbox-latte.png": "compare/build/PL-list-latte.png",
  "pr-review.png": "compare/build/PRD-Session-mocha.png",
  "pr-review-latte.png": "compare/build/PRD-Session-latte.png",
  "review-zen.png": "compare/build/ZS-change-mocha.png",
  "review-zen-latte.png": "compare/build/ZS-change-latte.png",
  "review-zen-end.png": "compare/build/ZS-end-mocha.png",
  "review-zen-end-latte.png": "compare/build/ZS-end-latte.png",
  "pr-zen.png": "compare/build/ZM-change-mocha.png",
  "pr-zen-latte.png": "compare/build/ZM-change-latte.png",
  "pr-zen-end.png": "compare/build/ZM-end-mocha.png",
  "pr-zen-end-latte.png": "compare/build/ZM-end-latte.png",
  "pr-threads.png": "compare/build/PRD-Threads-mocha.png",
  "pr-threads-latte.png": "compare/build/PRD-Threads-latte.png",
  "pr-iterations.png": "compare/build/PRD-Iterations-mocha.png",
  "pr-iterations-latte.png": "compare/build/PRD-Iterations-latte.png",
  "your-pr.png": "compare/build/F-Author-mocha.png",
  "your-pr-latte.png": "compare/build/F-Author-latte.png",
  "new-plan.png": "compare/build/PN-draft-mocha.png",
  "new-plan-latte.png": "compare/build/PN-draft-latte.png",
  "run-phase.png": "compare/build/PN-run-here-mocha.png",
  "run-phase-latte.png": "compare/build/PN-run-here-latte.png",
  "phase-done.png": "compare/build/I-Phase-mocha.png",
  "phase-done-latte.png": "compare/build/I-Phase-latte.png",
  "handoff.png": "compare/build/I-Handoff-mocha.png",
  "handoff-latte.png": "compare/build/I-Handoff-latte.png",
  "next-phase.png": "compare/build/I-Next-mocha.png",
  "next-phase-latte.png": "compare/build/I-Next-latte.png",
  "history.png": "compare/build/V-History-mocha.png",
  "history-latte.png": "compare/build/V-History-latte.png",
  "history-plans.png": "compare/build/I-History-mocha.png",
  "history-plans-latte.png": "compare/build/I-History-latte.png",
  "leader.png": "compare/build/K-leader-mocha.png",
  "leader-latte.png": "compare/build/K-leader-latte.png",
  "hints.png": "compare/build/K-hints-mocha.png",
  "hints-latte.png": "compare/build/K-hints-latte.png",
  "command-line.png": "compare/build/K-command-mocha.png",
  "command-line-latte.png": "compare/build/K-command-latte.png",
  "shortcuts.png": "compare/build/V-Keys-mocha.png",
  "shortcuts-latte.png": "compare/build/V-Keys-latte.png",
  "change-keys.png": "compare/build/KB-keys-mocha.png",
  "change-keys-latte.png": "compare/build/KB-keys-latte.png",
  "workspace.png": "compare/build/Workspace-mocha.png",
  "workspace-latte.png": "compare/build/Workspace-latte.png",
  "pane-keys.png": "compare/build/Workspace-keys-mocha.png",
  "pane-keys-latte.png": "compare/build/Workspace-keys-latte.png",
  "coordinator-new.png": "compare/build/CO-new-mocha.png",
  "coordinator-new-latte.png": "compare/build/CO-new-latte.png",
  "coordinator-proposal.png": "compare/build/CO-proposes-mocha.png",
  "coordinator-proposal-latte.png": "compare/build/CO-proposes-latte.png",
  "coordinator-working.png": "compare/build/CO-working-mocha.png",
  "coordinator-working-latte.png": "compare/build/CO-working-latte.png",
  "coordinator-passes-on.png": "compare/build/CO-passes-on-mocha.png",
  "coordinator-passes-on-latte.png": "compare/build/CO-passes-on-latte.png",
  "coordinator-decided.png": "compare/build/CO-decided-mocha.png",
  "coordinator-decided-latte.png": "compare/build/CO-decided-latte.png",
  "coordinator-rules.png": "compare/build/CO-rules-mocha.png",
  "coordinator-rules-latte.png": "compare/build/CO-rules-latte.png",
  "coordinator-stopped.png": "compare/build/CO-session-stopped-mocha.png",
  "coordinator-stopped-latte.png": "compare/build/CO-session-stopped-latte.png",
  "coordinator-landing.png": "compare/build/CO-landing-mocha.png",
  "coordinator-landing-latte.png": "compare/build/CO-landing-latte.png",
  "coordinator-two.png": "compare/build/CO-two-mocha.png",
  "coordinator-two-latte.png": "compare/build/CO-two-latte.png",
  "rail.png": "compare/build/SR-rail-10-mocha.png",
  "rail-latte.png": "compare/build/SR-rail-10-latte.png",
  "phone-pair.png": "compare/build/PH-pair-mocha.png",
  "phone-pair-latte.png": "compare/build/PH-pair-latte.png",
  "devops-my-work.png": "compare/build/my-work-mocha.png",
  "devops-my-work-latte.png": "compare/build/my-work-latte.png",
  "devops-item.png": "compare/build/item-mocha.png",
  "devops-item-latte.png": "compare/build/item-latte.png",
  "devops-item-folded.png": "compare/build/item-folded-mocha.png",
  "devops-item-folded-latte.png": "compare/build/item-folded-latte.png",
  "devops-sprint.png": "compare/build/sprint-mocha.png",
  "devops-sprint-latte.png": "compare/build/sprint-latte.png",
  "devops-board.png": "compare/build/sprint-board-mocha.png",
  "devops-board-latte.png": "compare/build/sprint-board-latte.png",
  "devops-threads.png": "compare/build/threads-mocha.png",
  "devops-threads-latte.png": "compare/build/threads-latte.png",
  "devops-all-items.png": "compare/build/all-items-mocha.png",
  "devops-all-items-latte.png": "compare/build/all-items-latte.png",
  "settings-appearance.png": "settings-appearance-mocha.png",
  "settings-appearance-latte.png": "settings-appearance-latte.png",
  "settings-alerts.png": "settings-needs-you-mocha.png",
  "settings-alerts-latte.png": "settings-needs-you-latte.png",
} as const;

/** Copies each picture from `from` (dist/screenshots) to `to`, and fails on any shot the visual tests didn't take. */
export function copyShots(from: string, to: string): string[] {
  const missing = Object.values(SHOTS).filter((shot) => !existsSync(join(from, shot)));
  if (missing.length > 0) throw new Error(`The visual tests took no ${missing.join(", ")} in ${from}`);
  mkdirSync(to, { recursive: true });
  return Object.entries(SHOTS).map(([picture, shot]) => {
    copyFileSync(join(from, shot), join(to, picture));
    return picture;
  });
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, "..");
  const written = copyShots(join(root, "dist", "screenshots"), join(root, "docs", "guide", "images"));
  process.stdout.write(`Wrote docs/guide/images: ${written.join(", ")}\n`);
}
