// The review skills on what a session changed itself, under Claude's last answer in its chat (plan RV6, boards
// RV-session-start and RV-session-found): the skills to start, how a run goes, and what it found, for you to tick what
// Claude fixes. A run is another session in the same folder.

import type { UIMessage } from "@tanstack/ai";
import { type KeyboardEvent, useEffect, useMemo, useState } from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { OwnFinding, OwnReview } from "../../shared/findings.js";
import type { ReviewSkill } from "../../shared/review-skills.js";
import { startedFirst } from "../../shared/still-runs.js";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { Spark } from "../../ui/components/Spark.js";
import { isKey, useKeys } from "../bound-keys.js";
import { bridge } from "../bridge.js";
import { useNow } from "../chat/agents.js";
import { ageOf } from "../clock.js";
import { errorText } from "../error-text.js";
import { providerName } from "../parts/provider-badge.js";
import { SeverityTag } from "../parts/SeverityTag.js";
import { useRunsOn } from "../pulls/runs.js";
import type { Run } from "../pulls/skill-runs.js";
import { numbered, reviewMessage, type SentComment } from "../review/comments.js";
import type { AskedAt } from "../review/find-asked.js";
import { counted } from "../window/sessions.js";
import { hasRead, type Work, workOf } from "./work.js";
import "./own-reviews.css";

type Props = {
  info: Pick<SessionInfo, "id" | "link" | "reviews" | "comments" | "provider">;
  messages: readonly UIMessage[];
  /** A turn runs. */
  busy: boolean;
  /** The session takes a message. */
  live: boolean;
  send: (text: string) => void;
  /** Goes to the findings in Review. */
  onReview: () => void;
  /** Goes through the findings one at a time. */
  onOne: () => void;
  /** Goes to a finding's line in Review. */
  onLine: (at: AskedAt) => void;
};

const agoOf = (ms: number) => (ms < 60_000 ? "just now" : ms < 3_600_000 ? `${lasting(ms)} ago` : `${ageOf(ms)} ago`);
const lasting = (ms: number) => (ms < 60_000 ? "under a minute" : `${Math.floor(ms / 60_000)} min`);
const readsSince = (run: Run) => (run.state === "works" ? run.since : startedFirst(run.goesOn));
const nameOf = (path: string) => path.split("/").at(-1) ?? path;

export function OwnReviews(props: Props) {
  const { info, messages, busy } = props;
  const { id, link, reviews = [] } = info;
  const { runs, calls } = useRunsOn((skill) => skill.of !== undefined && skill.of === link);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  // Every open chat has this, and most have no review whose age it says.
  const now = useNow(runs.length > 0 || reviews.some((r) => !r.over));
  const work = useMemo(() => (busy ? null : workOf(messages)), [busy, messages]);
  const skills = useSkills(id, work !== null && work.files > 0, setError);
  const attempt = (does: () => Promise<unknown>, what: string) => {
    setError(null);
    does().catch((err: unknown) => setError(`${what}: ${errorText(err)}`));
  };
  // Main reads the folder first, and a second press meanwhile would start a second review.
  const start = (name: string) => {
    setStarting(true);
    attempt(
      () =>
        bridge()
          .review.startSkill(id, name)
          .finally(() => setStarting(false)),
      `Couldn't start ${name}`,
    );
  };
  const open = reviews.filter((r) => !r.over && r.findings.length > 0);
  // One whose turn is over goes on while its helpers read.
  const goes = runs.filter((r) => r.state === "works" || r.state === "waits" || r.goesOn.length > 0);
  const offers = work !== null && open.length === 0 && goes.length === 0;
  const said = offers ? standOf({ work, reviews, runs, now }) : null;
  const line = said !== null && (skills.length > 0 || said.run !== undefined);
  if (open.length === 0 && goes.length === 0 && !line && error === null) return null;
  return (
    <div className="kd-own-reviews">
      {open.map((r) => (
        <Found
          key={r.by}
          {...props}
          review={r}
          now={now}
          onTick={(n, ticked) => attempt(() => bridge().review.tick(id, r.by, n, ticked), "Couldn't keep that tick")}
          onOver={() => attempt(() => bridge().review.over(id, r.by), `Couldn't put ${r.by}'s findings away`)}
          onSent={(sent) =>
            attempt(async () => {
              await bridge().review.reviewed(id, sent);
              await bridge().review.over(id, r.by);
            }, "The findings were sent, but what you asked for wasn't kept")
          }
          onFailed={setError}
        />
      ))}
      {goes.map((run) => (
        <section key={run.id} className="kd-own-review-line" aria-label={`${run.skill} on these changes`}>
          <p>
            {run.state !== "waits" && <Spark size={14} />}
            <b>{run.skill}</b>
            {run.state === "waits"
              ? " waits for your answer."
              : ` reads these changes · ${lasting(now - readsSince(run))}`}
          </p>
          <Button variant="secondary" onClick={() => calls?.open(run.id)}>
            {run.state === "waits" ? "Answer" : "Open its chat"}
          </Button>
        </section>
      ))}
      {line && (
        <section className="kd-own-review-line" aria-label="Review these changes">
          <p>
            <b>{said.head}</b> {said.more}
          </p>
          {said.run && (
            <Button variant="quiet" onClick={() => said.run && calls?.open(said.run.id)}>
              Open its chat
            </Button>
          )}
          {skills.map((s) => (
            <Button
              key={s.name}
              variant="secondary"
              title={s.description}
              disabled={starting}
              onClick={() => start(s.name)}
            >
              {s.name}
            </Button>
          ))}
        </section>
      )}
      {error !== null && (
        <p className="kd-own-review-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** The review skills of the session's folder, read once it has changes; none until then. */
function useSkills(id: string, hasChanges: boolean, onError: (why: string) => void): readonly ReviewSkill[] {
  const [skills, setSkills] = useState<readonly ReviewSkill[]>([]);
  useEffect(() => {
    if (!hasChanges) return;
    let isCurrent = true;
    bridge()
      .review.skills(id)
      .then(
        (read) => isCurrent && setSkills(read),
        (err: unknown) => isCurrent && onError(`Couldn't read your review skills: ${errorText(err)}`),
      );
    return () => {
      isCurrent = false;
    };
  }, [id, hasChanges, onError]);
  return skills;
}

type Stand = { head: string; more: string; run?: Run };

/** What the line that offers the skills says of the changes; null when there are none to review. */
function standOf(of: { work: Work; reviews: readonly OwnReview[]; runs: readonly Run[]; now: number }): Stand | null {
  const { work, reviews, runs, now } = of;
  if (work.files === 0) return null;
  const last = reviews.toSorted((a, b) => b.at - a.at)[0];
  const run = runs.toSorted((a, b) => b.since - a.since)[0];
  // What came after the last change stands; the newer of the run and what was handed in says it.
  if (run && run.since > work.at && !reviews.some((r) => r.by === run.skill && r.at > work.at)) {
    if (run.state === "stopped") return { head: `${run.skill} stopped.`, more: run.error ?? "", run };
    return { head: `${run.skill} is done.`, more: "It handed no findings in, so its answer is in its chat.", run };
  }
  if (last && hasRead(last, work))
    return last.over
      ? null
      : { head: `${last.by} found nothing to fix.`, more: agoOf(now - last.at), ...(run && { run }) };
  const files = work.files === 1 ? "this file" : `these ${work.files} files`;
  return {
    head: last ? `Changed since ${last.by} read it.` : "Not reviewed yet.",
    more: `A review skill reads ${files} in a session of its own.`,
  };
}

/** What one skill found: the ticked ones go to Claude as comments of a review, which it answers one by one. */
function Found(
  props: Props & {
    review: OwnReview;
    now: number;
    onTick: (n: number, ticked: boolean) => void;
    onOver: () => void;
    onSent: (sent: SentComment[]) => void;
    onFailed: (why: string) => void;
  },
) {
  const { info, review, now, busy, live, onTick, onOver } = props;
  const { by, at, findings } = review;
  const who = providerName(info.provider);
  const chips = useKeys();
  const ticked = findings.filter((f) => f.ticked);
  const fix = () => {
    if (ticked.length === 0) return onOver();
    const sent = numbered(ticked.map(commentOf), info.comments);
    try {
      props.send(reviewMessage("changes", `with ${by}`, sent));
    } catch (err) {
      return props.onFailed(`The findings weren't sent: ${errorText(err)}`);
    }
    props.onSent(sent);
  };
  const tickAll = (on: boolean) => {
    for (const [n, f] of findings.entries()) if (f.ticked !== on) onTick(n, on);
  };
  const canFix = !busy && live;
  // Only while the focus is in the card: in the message box you write with these.
  const onKeyDown = (e: KeyboardEvent) => {
    const { target } = e;
    if (isKey(e.nativeEvent, "pull.zen")) {
      e.preventDefault();
      return props.onOne();
    }
    if (e.key !== "Enter" || e.repeat || !(target instanceof HTMLInputElement) || !canFix) return;
    e.preventDefault();
    fix();
  };
  const title = `${by} found ${counted(findings.length, "thing")}`;
  return (
    <ContextMenu
      top={{ kind: "title", title, at: "" }}
      groups={[
        [
          { label: "Tick all", onSelect: () => tickAll(true) },
          { label: "Tick none", onSelect: () => tickAll(false) },
        ],
        [{ label: "Discard them all", onSelect: onOver }],
      ]}
    >
      <section className="kd-own-review" aria-label={title} onKeyDown={onKeyDown}>
        <header>
          <Spark size={14} />
          <b>{title}</b>
          <span>{agoOf(now - at)}</span>
        </header>
        <ul>
          {findings.map((f, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a review's findings keep their order, and two can be alike.
            <li key={n}>
              <label>
                <input
                  type="checkbox"
                  aria-label={`Have ${who} fix: ${f.title}`}
                  checked={f.ticked}
                  onChange={(e) => onTick(n, e.target.checked)}
                />
                <span>
                  <SeverityTag of={f.severity} />
                </span>
                <span title={f.happens}>{f.title}</span>
              </label>
              <button
                type="button"
                title={`${f.path}:${f.line} in Review`}
                onClick={() => props.onLine({ asked: spotOf(f), code: f.before?.[0] ?? null })}
              >
                {nameOf(f.path)}:{f.line}
              </button>
            </li>
          ))}
        </ul>
        <footer>
          <Button variant="primary" kbd="↵" disabled={!canFix && ticked.length > 0} onClick={fix}>
            {ticked.length > 0 ? `Have ${who} fix ${ticked.length}` : "Leave them all"}
          </Button>
          <Button variant="secondary" kbd={chips("pull.zen")} onClick={props.onOne}>
            One at a time
          </Button>
          <Button variant="secondary" kbd={chips("session.review")} onClick={props.onReview}>
            Open in Review
          </Button>
        </footer>
      </section>
    </ContextMenu>
  );
}

const spotOf = ({ path, line }: OwnFinding) => ({ path, line, removed: false });
const commentOf = (f: OwnFinding) => ({ ...spotOf(f), text: f.text, ...(f.before && { before: f.before }) });
