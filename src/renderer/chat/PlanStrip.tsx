// The plan strip over the session view (board I · 1 A phase ends, plan HO1b): how full the session's context is, with a
// tick where Claude Code compacts on its own, and what fills it on a click (board CX-open); for a session that runs a
// plan's phase, where it is in the plan (HO2b, board I-Plan); and Open PR while its pushed branch has no pull request
// (board OP-strip), or how that one is doing (board OP-status). Of a session a coordinator started it says instead where
// its work is on its way out from Landing (plan OP5, boards CO-out, CO-out-pushed, CO-out-opened and
// CO-out-failed). Once the pull request was merged it says that, with Archive (board OP-merged).

import type { UsageInfo } from "@moonvane/core/protocol";
import { numberOfKey } from "@moonvane/pulls/protocol";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { type CSSProperties, Suspense, useState } from "react";
import type { PlanView } from "../../main/plans/plans.js";
import type { SessionPullTarget } from "../../main/pulls/session-pull.js";
import type { WayOut } from "../../shared/landing.js";
import { BranchIcon } from "../../ui/components/BranchIcon.js";
import { Button } from "../../ui/components/Button.js";
import { PlanIcon } from "../../ui/components/PlanIcon.js";
import { PullIcon } from "../../ui/components/SessionRow.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { useKeys } from "../bound-keys.js";
import { ErrorBoundary } from "../ErrorBoundary.js";
import { lazyView } from "../lazy-view.js";
import type { Standing } from "../pulls/next.js";
import { PlanRings, whereIn } from "./PlanRings.js";

const ContextDetails = lazyView(async () => (await import("./ContextDetails.js")).ContextDetails);

/** "612k": tokens in thousands, as the board writes them. */
const thousands = (tokens: number) => `${Math.round(tokens / 1000)}k`;

type OpenedPull = { key: string; number: string; draft: boolean } & Standing;

/** `ago`: how long ago MoonVane saw that it was merged, "4 min ago". */
export type MergedPull = { number: string; target: string; ago: string };

/** Where the work of a coordinator's session is, with its branch and how many commits of it no remote has. */
export type OnItsWay = { out: WayOut; branch: string; commits: number };

/**
 * The plan strip, named Plan as the board's is: where the session is in its plan when it runs one, and the
 * context meter once the session has read it.
 */
export function PlanStrip(props: {
  plan: PlanView | null;
  context: UsageInfo["context"] | undefined;
  /** In a plan session, Settings' Suggest a handoff at: past it the meter turns peach (HO4c); null outside a plan. */
  warnAt: number | null;
  /** Whether the Plan pane shows, which the plan's button toggles. */
  pane: boolean;
  onPane: () => void;
  /** While the start stands over the session's view, the strip lies under its scrim and takes no clicks or focus. */
  covered: boolean;
  /** True while Claude is paused in PreCompact waiting for Hand off or Compact (PL12). */
  pausedCompact?: boolean;
  /** The session's pushed branch, while it has no pull request yet. */
  pull: SessionPullTarget | null;
  onOpenPull: () => void;
  /** Whether the session runs, so it can compact or say again what fills its context. */
  live: boolean;
  /** False when the session's provider does not report a per-category context breakdown. */
  contextParts?: boolean;
  /** Sends /compact, as the session menu does. */
  onCompact: () => void;
  onReadAgain: () => void;
  /** Your open pull request from the session's branch. */
  opened: OpenedPull | null;
  onGoToPull: (key: string) => void;
  /** What is left to do on its coordinator's Landing. */
  onItsWay: OnItsWay | null;
  onLanding: () => void;
  /** The merged pull request of the session's branch. */
  merged: MergedPull | null;
  onArchive: () => void;
}) {
  return (
    <section
      aria-label="Plan"
      className="kd-plan-strip"
      inert={props.covered}
      data-covered={props.covered || undefined}
    >
      {props.plan && (
        <Where plan={props.plan} pane={props.pane} onPane={props.onPane} pausedCompact={props.pausedCompact === true} />
      )}
      {props.pull && <NoPullYet pull={props.pull} inPlan={props.plan !== null} onOpen={props.onOpenPull} />}
      {props.opened && <Opened pull={props.opened} inPlan={props.plan !== null} onGo={props.onGoToPull} />}
      {props.onItsWay && (
        <OutFromLanding {...props.onItsWay} inPlan={props.plan !== null} onLanding={props.onLanding} />
      )}
      {props.merged && <Merged pull={props.merged} inPlan={props.plan !== null} onArchive={props.onArchive} />}
      {props.context && <ContextMeter {...props} context={props.context} />}
    </section>
  );
}

/**
 * Where the session is in its plan, in one button that shows or hides the Plan pane, which lists the phases: the plan's
 * name, a ring per phase with this session's outlined, and `Phase 2/5 · Payment service`.
 */
function Where({
  plan,
  pane,
  onPane,
  pausedCompact,
}: {
  plan: PlanView;
  pane: boolean;
  onPane: () => void;
  pausedCompact: boolean;
}) {
  const at = whereIn(plan);
  const called = plan.title ?? plan.file;
  return (
    <>
      <button
        type="button"
        className="kd-plan-where"
        aria-pressed={pane}
        title={`${pane ? "Hide" : "Show"} the plan: ${called}, ${at}`}
        onClick={onPane}
      >
        <PlanIcon />
        <span className="kd-plan-name">{called}</span> <PlanRings plan={plan} />
        <span className="kd-plan-at">{at}</span>
      </button>
      {pausedCompact && (
        <span className="kd-plan-holding" role="status" title="Paused before compact">
          Paused before compact
        </span>
      )}
      {!pausedCompact && plan.holdingHandoff === "queued" && (
        <span className="kd-plan-holding" role="status" title="Handoff waits for queued message">
          Handoff waits for queued message
        </span>
      )}
      {plan.error && (
        <span className="kd-plan-error" title={plan.error}>
          Can't read the plan: {plan.error}
        </span>
      )}
      <span className="kd-plan-gap" />
    </>
  );
}

/** The pushed branch and Open PR. In a plan it is only the branch's name, so where the session is keeps its room. */
function NoPullYet({ pull, inPlan, onOpen }: { pull: SessionPullTarget; inPlan: boolean; onOpen: () => void }) {
  const { source, target, commits } = pull;
  const pushed = `${commits} ${commits === 1 ? "commit" : "commits"} pushed`;
  return (
    <div className="kd-strip-pull">
      <BranchIcon />
      <span className="kd-strip-pull-words" title={`${source} into ${target} · ${pushed}`}>
        <b>{source}</b>
        {!inPlan && (
          <span className="kd-strip-pull-more">
            {" "}
            into <b>{target}</b> · {pushed}
          </span>
        )}
      </span>
      <Button variant="primary" onClick={onOpen}>
        Open PR
      </Button>
    </div>
  );
}

/** What stands after the branch, or the pull request of a repository that isn't tracked. */
function wayWords({ out, commits }: OnItsWay): string {
  const { next, others, pull, signIn } = out;
  if (next === "push") {
    const left = commits > 0 ? `${commits} ${commits === 1 ? "commit" : "commits"} not pushed` : "not pushed";
    const rest = others > 0 ? ` with ${others} ${others === 1 ? "other" : "others"}` : "";
    return `${left} · goes out from Landing${rest}`;
  }
  if (next === "open" && signIn !== undefined)
    return `pushed · sign in to ${signIn} on Landing to open its pull request`;
  if (next === "open") return "pushed · its pull request is opened on Landing";
  return `track ${pull?.untracked} on Landing to follow it here`;
}

/** Where its work is on its way out, and Open Landing. In a plan it is only the branch or the number, as for the others. */
function OutFromLanding(props: OnItsWay & { inPlan: boolean; onLanding: () => void }) {
  const { out, branch, inPlan, onLanding } = props;
  const { next, failed, pull } = out;
  const name = next === null && pull ? numberOfKey(pull.key) : branch;
  const stopped = failed !== undefined && (next === "push" ? "not pushed" : "no pull request");
  const words = stopped ? failed?.replace(/\.$/, "") : wayWords(props);
  return (
    <div className="kd-strip-pull">
      {next === null ? <PullIcon /> : <BranchIcon />}
      <span className="kd-strip-pull-words" title={`${name} · ${stopped ? `${stopped} · ` : ""}${words}`}>
        <b>{name}</b>
        {!stopped && !inPlan && <span className="kd-strip-pull-more"> · {words}</span>}
      </span>
      {stopped && (
        <span className="kd-strip-pull-pill" data-state="error">
          {stopped}
        </span>
      )}
      {stopped && !inPlan && <span className="kd-strip-pull-words kd-strip-pull-more">{words}</span>}
      <Button variant="secondary" onClick={onLanding}>
        Open Landing
      </Button>
    </div>
  );
}

function Mark({ path }: { path: string }) {
  return (
    <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-plan-icon">
      <path d={path} />
    </svg>
  );
}

const BUILD = {
  running: { icon: <StatusRing state="working" size={14} />, text: "Build running" },
  passed: { icon: <Mark path="M3 8.5l3.5 3.5L13 4.5" />, text: "Build passed" },
  failed: { icon: <Mark path="M4 4l8 8M12 4l-8 8" />, text: "Build failed" },
};

/** How the pull request is doing, and Go to PR. In a plan it is only the last thing to say, as the branch is before it. */
function Opened({ pull, inPlan, onGo }: { pull: OpenedPull; inPlan: boolean; onGo: (key: string) => void }) {
  const { number, draft, build, last } = pull;
  // Where there is no room for more, the build is said only when nothing comes after it.
  const more = last ? "kd-strip-pull-more" : undefined;
  return (
    <div className="kd-strip-pull">
      <PullIcon />
      <b>{number}</b>
      {draft && !inPlan && <span className="kd-strip-pull-pill kd-strip-pull-more">Draft</span>}
      {build && !(inPlan && last) && (
        <span className={["kd-strip-pull-build", more].filter(Boolean).join(" ")} data-build={build}>
          {BUILD[build].icon}
          {BUILD[build].text}
        </span>
      )}
      {last && (
        <span className="kd-strip-pull-words" title={last.text}>
          <span className={last.state ? "kd-strip-pull-pill" : undefined} data-state={last.state ?? undefined}>
            {last.text}
          </span>
        </span>
      )}
      <Button variant="secondary" onClick={() => onGo(pull.key)}>
        Go to PR
      </Button>
    </div>
  );
}

/** That the pull request was merged, and Archive. In a plan it is without where it went, as the others are. */
function Merged(props: { pull: MergedPull; inPlan: boolean; onArchive: () => void }) {
  const { number, target, ago } = props.pull;
  const chips = useKeys();
  return (
    <div className="kd-strip-pull">
      <PullIcon />
      <b>{number}</b>
      <span className="kd-strip-pull-pill" data-state="done">
        Merged
      </span>
      {!props.inPlan && (
        <span className="kd-strip-pull-words kd-strip-pull-more" title={`into ${target} ${ago}`}>
          into <b>{target}</b> {ago}
        </span>
      )}
      <Button variant="secondary" kbd={chips("session.archive")} onClick={props.onArchive}>
        Archive
      </Button>
    </div>
  );
}

/** The meter, which opens what fills the context (board CX-open). */
function ContextMeter({
  context,
  warnAt,
  live,
  contextParts = true,
  onCompact,
  onReadAgain,
}: {
  context: NonNullable<UsageInfo["context"]>;
  warnAt: number | null;
  live: boolean;
  contextParts?: boolean;
  onCompact: () => void;
  onReadAgain: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Rounded as the status bar's `ctx 61%` is, so the two never disagree.
  const used = Math.round(context.percent);
  const past = warnAt !== null && used >= warnAt;
  const tick = context.autoCompact === null ? null : Math.round((context.autoCompact / context.max) * 100);
  const says = [
    past ? `Past ${warnAt}%, a good time to hand off` : "",
    tick === null ? "" : `Claude Code compacts at ${tick}%`,
  ].filter(Boolean);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* The title says what the bar's colour and tick mean, to a pointer and to a screen reader. */}
      <PopoverTrigger className="kd-context" title={says.join("; ") || undefined}>
        <span className="kd-context-name">Context</span>{" "}
        <span className="kd-context-figure">
          {thousands(context.tokens)} · {used}%
        </span>
        {/* A styled bar rather than <meter>, which can't hold the tick; as the footer's usage bars are. */}
        <span
          className="kd-context-bar"
          data-past={past || undefined}
          style={{ "--used": `${used}%` } as CSSProperties}
          aria-hidden="true"
        >
          {tick !== null && <span className="kd-context-tick" style={{ left: `${tick}%` }} />}
        </span>
      </PopoverTrigger>
      <PopoverContent className="kd-context-pop" side="bottom" align="end" sideOffset={4}>
        <PopoverTitle className="kd-context-title">What fills the context</PopoverTitle>
        <ErrorBoundary view="The list">
          <Suspense fallback={null}>
            <ContextDetails
              {...{ context, live, contextParts, onReadAgain }}
              onCompact={() => {
                setOpen(false);
                onCompact();
              }}
            />
          </Suspense>
        </ErrorBoundary>
      </PopoverContent>
    </Popover>
  );
}
