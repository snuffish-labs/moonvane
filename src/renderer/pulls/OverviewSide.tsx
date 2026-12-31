import type { FirstRead, InboxPull, Policy } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { HelpMark } from "../help/HelpMark.js";
import { modKey } from "../keys.js";
import { Avatar } from "../parts/Avatar.js";
import { isGenerated } from "../review/generated.js";
import { isViewed, type Viewed } from "../review/viewed.js";
import { Facts } from "./About.js";
import { onGitHub, verdictWord } from "./host.js";
import { biggestFirst } from "./OverviewStates.js";
import { staying } from "./PostSheet.js";
import { progressOf } from "./progress.js";
import type { Pushed } from "./pushed.js";

/** A vote in Azure DevOps's own words, lower case as the board writes them in the reviewers list. */
const VOTES: Record<number, string> = {
  10: "approved",
  5: "approved with suggestions",
  0: "no vote",
  [-5]: "waiting for author",
  [-10]: "rejected",
};
/** A review in GitHub's. */
const REVIEWS: Record<number, string> = { 10: "approved", 0: "no review", [-5]: "requested changes" };
const votesOn = (pull: InboxPull) => (onGitHub(pull) ? REVIEWS : VOTES);

const POLICY = {
  passed: { ring: "done", word: "" },
  running: { ring: "idle", word: ", waiting" },
  failed: { ring: "error", word: ", not met" },
} as const satisfies Record<Policy["state"], { ring: string; word: string }>;

const countOf = (drafts: number) => (drafts === 1 ? "1 comment" : `${drafts} comments`);

/** Whether it is worth starting now: a draft or a broken build can still change under you. */
function readyOf(pull: InboxPull): string {
  if (pull.draft) return "Still a draft";
  if ("error" in pull.checks) return "";
  if (pull.checks.build === "failed") return "The build failed";
  return pull.checks.build === "running" ? "The build is still running" : "Ready to review";
}

/** Claude's first read of this push, null until it is in. */
export const readOf = (pull: InboxPull) => (pull.firstRead?.state === "read" ? pull.firstRead.read : null);

/** Your vote as Azure DevOps has it, 0 for none. */
export const voteOf = (pull: InboxPull) => pull.reviewers.find((r) => r.id === pull.me)?.vote ?? 0;

/** Claude found nothing to ask about: no step has a remark, and it suggests no comment. */
export const isCalm = (read: FirstRead) =>
  read.comments.length === 0 && read.walk !== null && read.walk.steps.every((s) => s.remark === null);

/** In place of the minutes left, which only a read of Claude's has. */
function noTimeOf(read: InboxPull["firstRead"]): string {
  return read?.state === "queued" || read?.state === "reading"
    ? "the time comes with the walkthrough"
    : "no time estimate";
}

/**
 * The file the primary action opens: before you start, the one with the walkthrough's first likely bug, else the first
 * in Claude's order, and without a read the biggest; then the first one left. Undefined once every file is viewed.
 */
export function startOf(
  pull: InboxPull,
  files: FileDiff[],
  viewed: Viewed,
): { path: string; label: string } | undefined {
  const read = readOf(pull);
  const { seen, next } = progressOf(read ? files : biggestFirst(files), null, viewed, false);
  if (!next) {
    // Generated files aren't counted, but a pull request of nothing else still has them to look at.
    const left = files.every((f) => isGenerated(f)) && files.find((f) => !isViewed(viewed, f));
    return left ? { path: left.path, label: "Look at the generated files" } : undefined;
  }
  if (seen > 0) return { path: next.path, label: "Continue where you left off" };
  if (!read) return { path: next.path, label: "Start with the biggest file" };
  const steps = read.walk?.steps ?? [];
  // Nothing risky was found, so nothing is called the riskiest.
  const [step] = steps;
  if (step && isCalm(read) && files.some((f) => f.path === step.path))
    return { path: step.path, label: "Start with step 1" };
  const risky = steps.find((s) => s.remark?.kind === "bug" && files.some((f) => f.path === s.path));
  return { path: risky?.path ?? next.path, label: "Start with the riskiest file" };
}

/** The one thing to do next, with what it opens or what is left under it. */
function Primary(props: {
  start: ReturnType<typeof startOf>;
  startKey: string;
  /** What Finish review still sends: "3 comments, then your vote". */
  left: string;
  mac: boolean;
  pushed: Pushed | null;
  onNew: () => void;
  onShow: (path: string) => void;
  onFinish: () => void;
}) {
  const { start, startKey, left, mac, pushed, onNew, onShow, onFinish } = props;
  if (!start)
    return (
      <>
        <Button variant="primary" kbd={modKey(mac, "↵", true)} onClick={onFinish}>
          Finish review
        </Button>
        {left && <p className="kd-overview-by">{left}</p>}
      </>
    );
  if (pushed)
    return (
      <>
        <Button variant="primary" kbd={startKey} onClick={onNew}>
          Review what's new
        </Button>
        <p className="kd-overview-by">
          {pushed.paths.size === 1 ? "1 file" : `${pushed.paths.size} files`}, push {pushed.range.from} to{" "}
          {pushed.range.to}
        </p>
      </>
    );
  return (
    <>
      <Button variant="primary" kbd={startKey} onClick={() => onShow(start.path)}>
        {start.label}
      </Button>
      <p className="kd-overview-by">Opens {start.path.slice(start.path.lastIndexOf("/") + 1)}</p>
    </>
  );
}

/** How far your review is, a line each. `noTime` says why there are no minutes, while there are files left to read. */
function factsOf(of: {
  progress: ReturnType<typeof progressOf>;
  drafts: number;
  pull: InboxPull;
  noTime: string | null;
}): [string, string][] {
  const { progress, drafts, pull, noTime } = of;
  const vote = voteOf(pull);
  const { minutes } = progress;
  const facts: [string, string][] = [];
  if (progress.files > 0) facts.push(["Files", `${progress.seen} of ${progress.files} viewed`]);
  if (minutes && minutes.all > 0) facts.push(["Time", `~${minutes.left} min left`]);
  if (!minutes && noTime) facts.push(["Time", noTime]);
  if (drafts > 0) facts.push(["Comments", `${drafts} drafted`]);
  if (onGitHub(pull)) return [...facts, ["Verdict", vote === 0 ? "None yet" : `You ${REVIEWS[vote]}`]];
  return [...facts, ["Vote", vote === 0 ? "No vote yet" : `You voted: ${VOTES[vote]}`]];
}

function Policies({ pull }: { pull: InboxPull }) {
  const ready = readyOf(pull);
  const name = onGitHub(pull) ? "Checks" : "Policies";
  return (
    <section aria-label={name}>
      <h3 className="kd-pulls-caps">{name}</h3>
      {ready && (
        <p>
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
    </section>
  );
}

/**
 * Overview's rail: the one thing to do next, then how far your review is, the policies and the reviewers. A section
 * with nothing in it is left out.
 */
export function OverviewSide(props: {
  pull: InboxPull;
  files: FileDiff[];
  viewed: Viewed;
  /** Your draft comments Finish review sends, and the others, which stay. */
  drafts: number;
  older: number;
  /** The primary action's key: S beside a walkthrough, whose ↵ opens the step. */
  startKey: string;
  mac: boolean;
  /** What was pushed since you looked, while you haven't viewed it all: it comes before the rest. */
  pushed: Pushed | null;
  onNew: () => void;
  onShow: (path: string) => void;
  onFinish: () => void;
}) {
  const { pull, files, viewed, drafts, older, startKey, mac, pushed, onNew, onShow, onFinish } = props;
  const chapters = readOf(pull)?.chapters ?? null;
  const progress = progressOf(files, chapters, viewed, false);
  const start = startOf(pull, files, viewed);
  const generated = files.length - progress.files;
  const vote = voteOf(pull);
  const facts = factsOf({ progress, drafts, pull, noTime: start ? noTimeOf(pull.firstRead) : null });
  return (
    <aside className="kd-overview-side" aria-label="Your review">
      <section aria-label="Progress">
        {files.length > 0 && (
          <Primary
            start={start}
            startKey={startKey}
            left={[drafts > 0 && countOf(drafts), vote === 0 && `your ${verdictWord(pull)}`]
              .filter(Boolean)
              .join(", then ")}
            mac={mac}
            pushed={pushed}
            onNew={onNew}
            onShow={onShow}
            onFinish={onFinish}
          />
        )}
        <h3 className="kd-pulls-caps">
          Your review
          <HelpMark part="review.finish" />
        </h3>
        {files.length > 0 && (
          <progress
            className="kd-review-progress"
            aria-label="Files viewed"
            value={progress.seen}
            max={progress.files || 1}
          />
        )}
        <Facts facts={facts} />
        {generated > 0 && (
          <p className="kd-overview-by">
            {generated === 1 ? "1 generated file isn't counted" : `${generated} generated files aren't counted`}
          </p>
        )}
        {older > 0 && <p className="kd-overview-by">{staying(older)}</p>}
      </section>
      <Policies pull={pull} />
      {pull.reviewers.length > 0 && (
        <section aria-label="Reviewers">
          <h3 className="kd-pulls-caps">Reviewers</h3>
          <ul className="kd-pulls-reviewers">
            {pull.reviewers.map((r) => (
              <li key={r.id} className="kd-pulls-reviewer">
                <Avatar name={r.name} avatar={r.avatar} />
                <span className="kd-pulls-reviewer-name">
                  {r.id === pull.me ? "You" : r.name}
                  {r.required && ", required"}
                </span>
                <span className="kd-pulls-vote" data-vote={r.vote}>
                  {votesOn(pull)[r.vote]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
