import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyShots } from "../../scripts/docs-screenshots.ts";

/** Each guide picture and the shot under dist/screenshots it is copied from, less its mode. */
const PICTURES = [
  ["home", "compare/build/New-session"],
  ["setup-welcome", "compare/build/GS-welcome"],
  ["setup-claude", "compare/build/GS-claude"],
  ["tour", "compare/build/TR-play"],
  ["tour-marks", "compare/build/TR-marks"],
  ["connectors", "compare/build/SE-login"],
  ["schedule", "compare/build/New-session-when"],
  ["schedule-trust", "compare/build/Schedule-trust"],
  ["servers-and-plugins", "compare/build/SE-servers"],
  ["more-folders", "compare/build/New-session-folders"],
  ["worktree", "compare/build/WT-on"],
  ["your-server", "compare/build/SV-add"],
  ["bring-home-from-your-server", "compare/build/SV-bring"],
  ["server-phone-list", "compare/build/SV-phone-list"],
  ["server-phone-card", "compare/build/SV-phone-card"],
  ["cloud-new", "compare/build/CL-new"],
  ["cloud-rows", "compare/build/CL-rows"],
  ["cloud-done", "compare/build/CL-done"],
  ["cloud-asks", "compare/build/CL-asks"],
  ["cloud-home", "compare/build/CL-home"],
  ["needs-you", "compare/build/C-queue"],
  ["needs-you-asked", "compare/build/AW-asked"],
  ["chat", "compare/build/CT-open"],
  ["aside", "compare/build/CT-aside"],
  ["running-app", "compare/build/AP-claude"],
  ["terminal", "compare/build/TE-terminal"],
  ["edit-lines", "compare/build/V-edit"],
  ["other-app", "compare/build/CU-app"],
  ["other-app-card", "compare/build/CT-app"],
  ["checklist", "compare/build/CK-working"],
  ["subagents", "compare/build/SG-agents"],
  ["subagent", "compare/build/SG-open"],
  ["mcp-servers", "compare/build/MC-list"],
  ["review", "compare/build/V-Review"],
  ["review-answers", "compare/build/RV-answers"],
  ["ask-in-review", "compare/build/AQ-answer"],
  ["find", "compare/build/FN-diff"],
  ["pr-inbox", "compare/build/PL-list"],
  ["pr-review", "compare/build/PRD-Session"],
  ["review-findings", "compare/build/RV-session-found"],
  ["review-finding-one", "compare/build/RV-session-one"],
  ["review-zen", "compare/build/ZS-change"],
  ["review-zen-end", "compare/build/ZS-end"],
  ["pr-zen", "compare/build/ZM-change"],
  ["pr-zen-end", "compare/build/ZM-end"],
  ["pr-findings", "compare/build/RV-list"],
  ["pr-reviews", "compare/build/RV-running"],
  ["pr-threads", "compare/build/PRD-Threads"],
  ["pr-iterations", "compare/build/PRD-Iterations"],
  ["github-track", "compare/build/GH-track"],
  ["github-pulls", "compare/build/GH-pulls"],
  ["github-work", "compare/build/GH-work"],
  ["pipelines", "compare/build/PI-runs"],
  ["pipelines-short", "compare/build/PI-short"],
  ["github-merge", "compare/build/GH-merge"],
  ["your-pr", "compare/build/F-Author"],
  ["new-plan", "compare/build/PN-draft"],
  ["run-phase", "compare/build/PN-run-here"],
  ["phase-done", "compare/build/I-Phase"],
  ["handoff", "compare/build/I-Handoff"],
  ["next-phase", "compare/build/I-Next"],
  ["history", "compare/build/V-History"],
  ["history-plans", "compare/build/I-History"],
  ["leader", "compare/build/K-leader"],
  ["help", "compare/build/HL-on"],
  ["hints", "compare/build/K-hints"],
  ["command-line", "compare/build/K-command"],
  ["shortcuts", "compare/build/V-Keys"],
  ["change-keys", "compare/build/KB-keys"],
  ["workspace", "compare/build/Workspace"],
  ["pane-keys", "compare/build/Workspace-keys"],
  ["coordinator-new", "compare/build/CO-new"],
  ["coordinator-proposal", "compare/build/CO-proposes"],
  ["coordinator-plan", "compare/build/CO-proposes-plan"],
  ["coordinator-working", "compare/build/CO-working"],
  ["coordinator-passes-on", "compare/build/CO-passes-on"],
  ["coordinator-decided", "compare/build/CO-decided"],
  ["coordinator-rules", "compare/build/CO-rules"],
  ["coordinator-stopped", "compare/build/CO-session-stopped"],
  ["coordinator-done", "compare/build/CO-done"],
  ["coordinator-landing", "compare/build/CO-landing"],
  ["coordinator-left-out", "compare/build/CO-left-out"],
  ["coordinator-two", "compare/build/CO-two"],
  ["rail", "compare/build/SR-rail-10"],
  ["phone-pair", "compare/build/PH-pair"],
  ["devops-my-work", "compare/build/my-work"],
  ["devops-item", "compare/build/item"],
  ["devops-item-folded", "compare/build/item-folded"],
  ["devops-sprint", "compare/build/sprint"],
  ["devops-board", "compare/build/sprint-board"],
  ["devops-threads", "compare/build/threads"],
  ["devops-all-items", "compare/build/all-items"],
  ["template-save", "compare/build/LB-save"],
  ["template-make", "compare/build/LB-make-view"],
  ["template-edit", "compare/build/LB-edit"],
  ["template-use", "compare/build/LB-stage"],
  ["template-worktree", "compare/build/LB-stage-worktree"],
  ["template-new-session", "compare/build/LB-home"],
  ["library", "compare/build/LB-library-list"],
  ["library-pictures", "compare/build/LB-library-pictures"],
  ["performance", "compare/build/PM-lanes"],
  ["performance-foot", "compare/build/PM-foot"],
  ["settings-appearance", "settings-appearance"],
  ["settings-alerts", "settings-needs-you"],
] as const;

const SHOTS = PICTURES.flatMap(([, shot]) => [`${shot}-mocha.png`, `${shot}-latte.png`]);

function shots(names: readonly string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "shots-"));
  mkdirSync(join(dir, "compare", "build"), { recursive: true });
  for (const name of names) writeFileSync(join(dir, name), name);
  return dir;
}

describe("copyShots", () => {
  it("copies each build shot, the main window's and Settings', to the guide's picture name", () => {
    const to = join(mkdtempSync(join(tmpdir(), "guide-")), "images");
    expect(copyShots(shots(SHOTS), to)).toEqual(PICTURES.flatMap(([name]) => [`${name}.png`, `${name}-latte.png`]));
    for (const [name, shot] of PICTURES) {
      expect(readFileSync(join(to, `${name}.png`), "utf8")).toBe(`${shot}-mocha.png`);
      expect(readFileSync(join(to, `${name}-latte.png`), "utf8")).toBe(`${shot}-latte.png`);
    }
  });

  it("fails and writes nothing when the visual tests took a shot short", () => {
    const to = join(mkdtempSync(join(tmpdir(), "guide-")), "images");
    expect(() => copyShots(shots(SHOTS.slice(1)), to)).toThrow("took no compare/build/New-session-mocha.png");
    expect(existsSync(to)).toBe(false);
  });
});
