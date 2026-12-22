import type { InboxPull, Policy } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import type { Viewed } from "../review/ReviewView.js";
import { Details } from "./About.js";
import { Avatar } from "./Avatar.js";
import { progressOf } from "./progress.js";

/** A vote in Azure DevOps's own words, lower case as the board writes them in the reviewers list. */
const VOTES: Record<number, string> = {
  10: "approved",
  5: "approved with suggestions",
  0: "no vote",
  [-5]: "waiting for author",
  [-10]: "rejected",
};

const POLICY = {
  passed: { ring: "done", word: "" },
  running: { ring: "idle", word: ", waiting" },
  failed: { ring: "error", word: ", not met" },
} as const satisfies Record<Policy["state"], { ring: string; word: string }>;

/** Whether it is worth starting now: a draft or a broken build can still change under you. */
function readyOf(pull: InboxPull): string {
  if (pull.draft) return "Still a draft";
  if ("error" in pull.checks) return "";
  if (pull.checks.build === "failed") return "The build failed";
  return pull.checks.build === "running" ? "The build is still running" : "Ready to review";
}

/**
 * The file the primary action opens: before you start, the one with the walkthrough's first likely bug, else the first
 * in Claude's order; then the first one left. Undefined once every file is viewed.
 */
export function startOf(
  pull: InboxPull,
  files: FileDiff[],
  viewed: Viewed,
): { path: string; label: string } | undefined {
  const { seen, next } = progressOf(files, null, viewed, false);
  if (!next) return undefined;
  if (seen > 0) return { path: next.path, label: "Continue where you left off" };
  const steps = (pull.firstRead?.state === "read" && pull.firstRead.read.walk?.steps) || [];
  const risky = steps.find((s) => s.remark?.kind === "bug" && files.some((f) => f.path === s.path));
  return { path: risky?.path ?? next.path, label: "Start with the riskiest file" };
}

/**
 * Overview's right column: how far you are and the one thing to do next, then the pull request's details, your review,
 * the policies and the reviewers. A section with nothing in it is left out.
 */
export function OverviewSide(props: {
  pull: InboxPull;
  files: FileDiff[];
  viewed: Viewed;
  /** Your draft comments. */
  drafts: number;
  now: number;
  /** The primary action's key: S beside a walkthrough, whose ↵ opens the step. */
  startKey: string;
  onShow: (path: string) => void;
}) {
  const { pull, files, viewed, drafts, now, startKey, onShow } = props;
  const chapters = pull.firstRead?.state === "read" ? pull.firstRead.read.chapters : null;
  const progress = progressOf(files, chapters, viewed, false);
  const start = startOf(pull, files, viewed);
  const generated = files.length - progress.files;
  const vote = pull.reviewers.find((r) => r.id === pull.me)?.vote ?? 0;
  const ready = readyOf(pull);
  return (
    <aside className="kd-overview-side" aria-label="Your review">
      {files.length > 0 && (
        <section className="kd-overview-progress" aria-label="Progress">
          <p>
            <b>
              {progress.seen} of {progress.files}
            </b>{" "}
            files viewed
          </p>
          <progress
            className="kd-review-progress"
            aria-label="Files viewed"
            value={progress.seen}
            max={progress.files || 1}
          />
          {progress.minutes !== null && progress.minutes.all > 0 && (
            <p className="kd-threads-meta">
              ~{progress.minutes.left} of {progress.minutes.all} min left
            </p>
          )}
          {generated > 0 && (
            <p className="kd-threads-meta">
              {generated === 1 ? "1 generated file isn't counted" : `${generated} generated files aren't counted`}
            </p>
          )}
          {start && (
            <>
              <Button variant="primary" kbd={startKey} onClick={() => onShow(start.path)}>
                {start.label}
              </Button>
              <p className="kd-threads-meta">{start.path.slice(start.path.lastIndexOf("/") + 1)}</p>
            </>
          )}
        </section>
      )}
      <Details pull={pull} now={now} />
      <h3 className="kd-pulls-caps">Your review</h3>
      {drafts > 0 && (
        <p className="kd-overview-line">{drafts === 1 ? "1 comment drafted" : `${drafts} comments drafted`}</p>
      )}
      <p className="kd-overview-line">{vote === 0 ? "No vote yet" : `You voted: ${VOTES[vote]}`}</p>
      <h3 className="kd-pulls-caps">Policies</h3>
      {ready && (
        <p className="kd-overview-line">
          <b>{ready}</b>
        </p>
      )}
      {"error" in pull.checks ? (
        <p className="kd-pulls-error">Couldn't read the checks: {pull.checks.error}</p>
      ) : (
        <ul className="kd-pulls-policies">
          {pull.checks.list.map((p, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: one sync's list, never reordered; names can repeat.
            <li key={i}>
              <StatusRing state={POLICY[p.state].ring} size={12} />
              {p.name}
              {POLICY[p.state].word}
            </li>
          ))}
        </ul>
      )}
      {pull.reviewers.length > 0 && <h3 className="kd-pulls-caps">Reviewers</h3>}
      <ul className="kd-pulls-reviewers">
        {pull.reviewers.map((r) => (
          <li key={r.id} className="kd-pulls-reviewer">
            <Avatar name={r.name} avatar={r.avatar} />
            <span className="kd-pulls-reviewer-name">
              {r.id === pull.me ? "You" : r.name}
              {r.required && ", required"}
            </span>
            <span className="kd-pulls-vote" data-vote={r.vote}>
              {VOTES[r.vote]}
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
