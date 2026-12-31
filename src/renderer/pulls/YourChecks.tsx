import type { ExplainedBuild, FailedStep, InboxPull, Policy } from "@moonvane/azure-devops/protocol";
import { type MouseEvent, useState } from "react";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { ageOf } from "../clock.js";
import { Findable } from "../find/Findable.js";
import { HelpMark } from "../help/HelpMark.js";
import { BuildLog, buildWay, fixable, logUrl, whyOf } from "../parts/FailedBuild.js";
import { CardAction, type Fix, mainOf, onCard, type useFixes } from "./CardAction.js";
import { type Check, checksOf, stopsLine, votesLine } from "./checks.js";
import { hostOf, onGitHub } from "./host.js";
import { walk } from "./tab-keys.js";

const checkId = (c: Check) => `kd-yours-check-${c.policy.id}`;

/** The checks with the one picked, which the view's keys go through and act on. */
export function useChecks(props: {
  pull: InboxPull;
  builds: readonly ExplainedBuild[];
  fixes: ReturnType<typeof useFixes>;
  fix: (pull: InboxPull, build: ExplainedBuild, step: FailedStep) => Promise<string>;
  onOpenSession: (id: string) => void;
  wrap: boolean;
}) {
  const { pull, builds, fixes, fix, onOpenSession, wrap } = props;
  const [id, setId] = useState<string | null>(null);
  const checks = checksOf(pull, builds);
  const picked = checks.find((c) => c.policy.id === id) ?? checks[0];
  const goTo = (next: Check | undefined) => {
    if (!next) return;
    setId(next.policy.id);
    document.getElementById(checkId(next))?.scrollIntoView?.({ block: "nearest" });
  };
  // What a check's button and ↵ do: fix its build, or open the session that does. Null when no session can.
  const pressOf = ({ build }: Check) => {
    const step = build && fixable(build);
    if (!step) return null;
    const running = fixes.fixOf(build);
    return running?.state === "started"
      ? () => onOpenSession(running.session)
      : () => fixes.startFix(build, () => fix(pull, build, step));
  };
  return {
    ...{ checks, picked, pressOf, onPick: (c: Check) => setId(c.policy.id) },
    press: picked ? pressOf(picked) : null,
    // Null when they couldn't be read.
    count: "error" in pull.checks ? null : checks.length,
    ...walk(checks, picked, wrap, goTo),
  };
}

const STATE: Record<Policy["state"], { ring: RingState; word: string }> = {
  passed: { ring: "done", word: "passed" },
  running: { ring: "idle", word: "waiting" },
  failed: { ring: "error", word: "not met" },
};

/** Where a check stands: "must pass · failed 35m ago on 4e1b7d2". */
function standing({ policy, build }: Check, pull: InboxPull, now: number): string {
  // GitHub doesn't say which checks must pass.
  const must = policy.blocking ? "must pass · " : onGitHub(pull) ? "" : "optional · ";
  if (policy.about !== "build" || policy.state !== "failed") return `${must}${STATE[policy.state].word}`;
  if (!build) return `${must}failed`;
  const age = ageOf(Math.max(0, now - Date.parse(build.finished)));
  // A build of the pull request runs on its merge with the target, a commit you have never seen.
  const on = build.commit === pull.head ? ` on ${build.commit.slice(0, 7)}` : "";
  return `${must}failed ${age === "now" ? "just now" : `${age} ago`}${on}`;
}

/** What there is to say of a check beyond its state; null when MoonVane knows no more. */
function saysOf({ policy, build }: Check, pull: InboxPull, trouble: string | null): string | null {
  if (policy.state === "passed") return "Nothing to do.";
  if (build) return whyOf(build);
  if (policy.about === "build" && policy.state === "failed" && trouble)
    return `Couldn't read why it failed: ${trouble}`;
  return policy.about === "votes" ? votesLine(pull.reviewers, onGitHub(pull) ? "reviewed" : "voted") : null;
}

/** What a check's card offers on a right-click: its button and its run; none for a check with neither. */
function menuOf({ build }: Check, main: MenuAction | null): MenuAction[][] {
  if (!build) return [];
  const open = { label: buildWay(build), onSelect: () => window.open(logUrl(build), "_blank", "noopener") };
  return [...(main ? [[main]] : []), [open]];
}

/**
 * The Checks tab of your own pull request (board F-Author-checks): every policy, what stops the merge first. A failed
 * build that was read says why and shows its log, and its session can fix it.
 */
export function YourChecks(props: {
  pull: InboxPull;
  now: number;
  of: ReturnType<typeof useChecks>;
  fixOf: (build: ExplainedBuild) => Fix | null;
  ringOf: (session: string) => RingState | null;
  /** Its session asks on this page. */
  asks: boolean;
  /** Why failed builds on its host may be missing. */
  trouble: string | null;
}) {
  const { pull, now, fixOf, ringOf, asks, trouble } = props;
  const { checks, picked, onPick, pressOf } = props.of;
  const passed = checks.filter((c) => c.policy.state === "passed").length;
  return (
    <Findable>
      <div className="kd-yours-main" role="tabpanel" aria-label="Checks">
        {"error" in pull.checks && (
          <p className="kd-pulls-note" role="alert">
            Couldn't read the checks from {hostOf(pull)}: {pull.checks.error}
          </p>
        )}
        {"list" in pull.checks && checks.length === 0 && (
          <EmptyState scene="calm" line="This pull request has no checks." />
        )}
        {checks.length > 0 && (
          <>
            <div className="kd-yours-title">
              <h3>
                {stopsLine(checks, !onGitHub(pull))}
                <HelpMark part="yours.checks" />
              </h3>
              <span className="kd-pulls-tag">
                {passed} of {checks.length} passed
              </span>
            </div>
            {checks.some((c) => c.build && fixable(c.build)) && (
              <p className="kd-yours-lede">Fixes go to its session; nothing is pushed or posted until you say so.</p>
            )}
            <ul className="kd-yours-list">
              {checks.map((c) => {
                const press = pressOf(c);
                const says = saysOf(c, pull, trouble);
                const main =
                  c.build && press
                    ? {
                        picked: c === picked,
                        fix: fixOf(c.build),
                        asks,
                        main: "fix" as const,
                        onAct: press,
                        onOpenSession: press,
                      }
                    : null;
                const card = {
                  id: checkId(c),
                  className: "kd-yours-card",
                  "aria-current": c === picked || undefined,
                  "aria-label": c.policy.name,
                  onClick: (e: MouseEvent<HTMLElement>) => onCard(e) && onPick(c),
                };
                const body = (
                  <>
                    <span className="kd-yours-mark">
                      <StatusRing state={STATE[c.policy.state].ring} size={16} />
                    </span>
                    <div className="kd-yours-said">
                      <p className="kd-yours-who">
                        <b>{c.policy.name}</b>
                        <span className="kd-yours-place">{standing(c, pull, now)}</span>
                      </p>
                      {says && <p>{says}</p>}
                      {c.build && (
                        <>
                          <BuildLog build={c.build} />
                          <div className="kd-pulls-actions">
                            <a
                              className="kd-button"
                              data-variant="secondary"
                              href={logUrl(c.build)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {buildWay(c.build)} ↗
                            </a>
                          </div>
                        </>
                      )}
                    </div>
                    {main && <CardAction {...main} ringOf={ringOf} />}
                  </>
                );
                const groups = menuOf(c, main && mainOf(main));
                return groups.length > 0 ? (
                  <ContextMenu
                    key={c.policy.id}
                    render={<li />}
                    top={{ kind: "none", label: c.policy.name }}
                    groups={groups}
                    {...card}
                  >
                    {body}
                  </ContextMenu>
                ) : (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: J and K pick a card from the keyboard.
                  <li key={c.policy.id} {...card}>
                    {body}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Findable>
  );
}
