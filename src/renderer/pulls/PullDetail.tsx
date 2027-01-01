// What is said of the picked pull request (plan PV): in a panel beside the list, or under its row in a narrow view.

import type { InboxPull, Remark, Step } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Book, Check, Users, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { useKeys } from "../bound-keys.js";
import { ageOf } from "../clock.js";
import { errorText } from "../error-text.js";
import { HelpMark } from "../help/HelpMark.js";
import type { HelpPart } from "../help/parts.js";
import { useRestFocus } from "../list/rest-focus.js";
import { Avatar } from "../parts/Avatar.js";
import { WithCode } from "../parts/WithCode.js";
import { WorkItemLink } from "./About.js";
import {
  branchLine,
  isToReview,
  newsOf,
  readLine,
  type Standing,
  saysOf,
  standingHeading,
  standingOf,
  stoppedBy,
  toReadOf,
} from "./detail.js";
import { Bars } from "./FoundCells.js";
import { closerLook } from "./found.js";
import { hostOf, numberOf, onGitHub, openThere } from "./host.js";
import { LinkedBox, type LinkedTo } from "./linked-place.js";
import type { Step as NextButton, NextStep } from "./NextStep.js";
import { keyOf, type NextPull, shortName } from "./next.js";
import { hasLatePush, hasNews, hasToWorkThrough } from "./place.js";
import { ReadAgain } from "./ReadAgain.js";
import { StepStory } from "./Steps.js";

const mac = navigator.userAgent.includes("Macintosh");

/** What ↵ does, in words. */
function opens({ pull, group }: NextPull): string {
  if (hasLatePush(pull)) return "See the push";
  if (pull.group === "yours") return hasToWorkThrough(pull) ? "Work through comments" : "Open";
  if (hasNews(pull)) return "Review what's new";
  return (group === "review" || group === "deps") && pull.viewed ? "Go on reviewing" : "Start review";
}

export type Acts = {
  onReview: () => void;
  onWhole: () => void;
  onSelfReview: () => void;
  /** Has Claude read it once more; undefined where nothing can. */
  onReadAgain: (() => Promise<void>) | undefined;
  /** Whether the key that syncs is Read again's: not while the list offers Try again, whose key it is. */
  readKey: boolean;
  step: NextStep;
  /** What else its keys do about it, after `step`. */
  also: NextButton | null;
  /** What the link that picked it is to, where ↵ goes on to; null without such a link. */
  linkedTo: LinkedTo | null;
};

/** What it does, in a sentence. */
function Does({ pull }: { pull: InboxPull }) {
  const { by, text } = saysOf(pull);
  return (
    <div className="kd-pull-part">
      {by === "author" && pull.group !== "yours" && (
        <h3 className="kd-pulls-caps">{shortName(pull.author.name)} writes</h3>
      )}
      <p className="kd-pull-does">
        <WithCode text={text} />
      </p>
    </div>
  );
}

/**
 * Its next step, where it has one, and ↵'s button. While the panel says what a link is to, the way on there is first, and
 * so is See the push before a merge.
 */
function Main(props: { entry: NextPull; picked: boolean } & Pick<Acts, "step" | "also" | "onReview" | "linkedTo">) {
  const { entry, picked, step, also, onReview, linkedTo } = props;
  const chips = useKeys(mac);
  const next = typeof step === "string" ? null : step;
  const looksFirst = entry.reason?.why === "late";
  const nextButton = next && (
    <Button
      variant={linkedTo || looksFirst ? "secondary" : "primary"}
      {...(picked ? { kbd: chips(next.shortcut) } : {})}
      onClick={next.run}
    >
      {next.label}
    </Button>
  );
  return (
    <>
      {!looksFirst && nextButton}
      {also && (
        <Button variant="secondary" {...(picked ? { kbd: chips(also.shortcut) } : {})} onClick={also.run}>
          {also.label}
        </Button>
      )}
      <Button
        variant={(next && !looksFirst) || linkedTo ? "secondary" : "primary"}
        {...(picked && !linkedTo ? { kbd: "↵" } : {})}
        onClick={onReview}
      >
        {opens(entry)}
      </Button>
      {looksFirst && nextButton}
    </>
  );
}

/** What to do about it. `picked`: its row has the keys, so ↵ is its main button's. */
function Do({ entry, picked, ...acts }: { entry: NextPull; picked: boolean } & Acts) {
  const { onReview, onWhole, onSelfReview, onReadAgain, readKey, step, also, linkedTo } = acts;
  const { pull } = entry;
  const chips = useKeys(mac);
  const line = readLine(pull.firstRead);
  return (
    <div className="kd-pull-part">
      <span className="kd-pulls-actions">
        <Main {...{ entry, picked, step, also, onReview, linkedTo }} />
        {hasNews(pull) && (
          <Button variant="secondary" {...(picked ? { kbd: chips("pulls.whole") } : {})} onClick={onWhole}>
            Whole pull request
          </Button>
        )}
        {pull.group === "yours" && (
          <Button variant="secondary" onClick={onSelfReview}>
            Start review
          </Button>
        )}
        {pull.firstRead?.state === "failed" && onReadAgain && (
          <ReadAgain key={keyOf(pull)} kbd={picked && readKey ? chips("pulls.sync") : null} onReadAgain={onReadAgain} />
        )}
      </span>
      {step && <p className="kd-pulls-note">{typeof step === "string" ? step : step.note}</p>}
      {line && <p className="kd-pulls-note">{line}</p>}
    </div>
  );
}

const MARKS: Record<Standing["mark"], ReactNode> = {
  votes: <Users aria-hidden="true" />,
  passed: <Check aria-hidden="true" />,
  failed: <X aria-hidden="true" />,
  open: <StatusRing state="idle" size={14} />,
};

const Line = ({ mark, lead, children }: { mark: ReactNode; lead?: string | undefined; children: ReactNode }) => (
  <>
    {mark}
    <span>
      {lead && (
        <>
          <strong>{lead}</strong>{" "}
        </>
      )}
      {children}
    </span>
  </>
);

/** What to look at closely, or why Claude read nothing. */
const Look = ({ kind, label, text }: { kind?: Remark["kind"]; label: string; text: string }) => (
  <li>
    <Line mark={<Bars {...(kind && { kind })} />} lead={label}>
      <WithCode text={text} />
    </Line>
  </li>
);

const LABELS: Record<Remark["kind"], string> = { bug: "Likely bug:", ask: "Worth asking:" };

/** How it stands, a line each. */
function Stands({ entry, now, children }: { entry: NextPull; now: number; children?: ReactNode }) {
  const stopped = stoppedBy(entry.pull);
  return (
    <ul className="kd-pull-lines">
      {children}
      {standingOf(entry, now).map(({ id, mark, lead, text, more }) => (
        <li key={id} data-mark={mark} title={more}>
          <Line mark={MARKS[mark]} lead={lead && (text ? `${lead}.` : lead)}>
            {text}
          </Line>
        </li>
      ))}
      {stopped && <Look {...stopped} />}
    </ul>
  );
}

const News = ({ what, more }: { what: string; more: string | null }) => (
  <>
    <strong>{what}.</strong> {more}
  </>
);

/** The work items it is for, a line each. */
function Tasks({ pull }: { pull: InboxPull }) {
  const items = "error" in pull.about ? [] : pull.about.workItems;
  if (items.length === 0) return null;
  return (
    <ul className="kd-pull-lines" aria-label={onGitHub(pull) ? "Issues" : "Work items"}>
      {items.map((item) => (
        <li key={item.id}>
          <Book aria-hidden="true" />
          <span>
            <WorkItemLink pull={pull} item={item} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The open row's body, where the list has the view to itself: what is new, how it stands and what to do about it. */
export function PullBody({ entry, picked, now, ...acts }: { entry: NextPull; picked: boolean; now: number } & Acts) {
  const { pull } = entry;
  const news = newsOf(entry, now);
  const look = closerLook(pull.firstRead);
  return (
    <div className="kd-pull-body">
      {acts.linkedTo && <LinkedBox {...acts.linkedTo} />}
      <Does pull={pull} />
      <Tasks pull={pull} />
      <Stands entry={entry} now={now}>
        {/* The row says why it is yours already, but not what Claude's read or a push brings. */}
        {isToReview(entry) && news.more && (
          <li data-mark="open">
            {MARKS.open}
            <span>
              <News {...news} />
            </span>
          </li>
        )}
        {look && <Look kind={look.kind} label={LABELS[look.kind]} text={look.text} />}
      </Stands>
      <Do entry={entry} picked={picked} {...acts} />
      <a className="kd-pull-link" href={pull.url} target="_blank" rel="noreferrer">
        {openThere(pull)}
      </a>
    </div>
  );
}

/** How long a pull request is picked before its changes are read, so going through the list reads none on the way. */
const SETTLE_MS = 250;

/** Reads the changes and the files the steps are about. */
export type ReadsPull = {
  diff: (pull: InboxPull) => Promise<FileDiff[]>;
  lines: (blob: string) => Promise<string[]>;
};

function Walked({ pull, steps, diff, lines }: { pull: InboxPull; steps: Step[] } & ReadsPull) {
  const [files, setFiles] = useState<FileDiff[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each sync brings a new `pull`; its steps are new only when Claude has read another push.
  useEffect(() => {
    let current = true;
    const reading = setTimeout(
      () =>
        diff(pull).then(
          (read) => current && setFiles(read),
          (err: unknown) => current && setError(errorText(err)),
        ),
      SETTLE_MS,
    );
    return () => {
      current = false;
      clearTimeout(reading);
    };
  }, [JSON.stringify(steps)]);
  return <StepStory {...{ steps, files, error, lines, mac }} />;
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="kd-pull-part">
    <h3 className="kd-pulls-caps">{title}</h3>
    {children}
  </section>
);

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** What to read, in Claude's order: with the lines of each step where there is room for them. */
function Reading({ pull, wide, diff, lines }: { pull: InboxPull; wide: boolean } & ReadsPull) {
  const read = toReadOf(pull);
  if (!read) return null;
  const steps = pull.firstRead?.state === "read" ? (pull.firstRead.read.walk?.steps ?? []) : [];
  return (
    <Part title={read.heading}>
      {wide && steps.length > 0 ? (
        <Walked key={keyOf(pull)} {...{ pull, steps, diff, lines }} />
      ) : (
        <ol className="kd-pull-order" aria-label="Read it in this order">
          {read.order.map(({ title, path, remark }, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: one read's steps, never reordered; two can share a title.
            <li key={i}>
              <span className="kd-tour-no">{i + 1}</span>
              <span>
                <WithCode text={title} />
                <code className="kd-pull-order-path" title={path}>
                  {nameOf(path)}
                </code>
                {remark && (
                  <span className="kd-pull-remark" data-kind={remark.kind}>
                    <Line mark={<Bars kind={remark.kind} />} lead={LABELS[remark.kind]}>
                      <WithCode text={remark.text} />
                    </Line>
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {read.found && <p className="kd-pulls-note">{read.found}</p>}
    </Part>
  );
}

function Branch({ pull, now }: { pull: InboxPull; now: number }) {
  const items = "error" in pull.about ? [] : pull.about.workItems;
  return (
    <Part title="Branch">
      {/* Said only when there is little else to go by. */}
      {items.length === 0 && pull.firstRead?.state === "failed" && !("error" in pull.about) && (
        <span className="kd-pulls-note">No linked task</span>
      )}
      <p className="kd-pull-branch" title={"error" in pull.stats ? pull.stats.error : undefined}>
        {branchLine(pull, now)}
      </p>
    </Part>
  );
}

/** What help says of the picked one: what is special about one of your own, or how to read the panel. */
function helpOf({ pull }: NextPull, step: NextStep): HelpPart {
  if (pull.group !== "yours" || step === null || typeof step === "string") return "pulls.picked";
  if (step.shortcut === "pulls.start") return "pulls.start";
  return pull.draft ? "pulls.ready" : "pulls.merge";
}

/** The picked pull request beside the list. `wide`: what to read stands beside the rest, with its lines. */
export function PullPanel(
  props: {
    entry: NextPull;
    picked: boolean;
    now: number;
    wide: boolean;
    /** Gives the focus back to the picked row. */
    onRest: () => void;
  } & Acts &
    ReadsPull,
) {
  const { entry, picked, now, wide, onRest, diff, lines, ...acts } = props;
  const { pull } = entry;
  const reading = <Reading {...{ pull, wide, diff, lines }} />;
  const parts = (
    <>
      {isToReview(entry) && (
        <Part title={newsOf(entry, now).heading}>
          <p>
            <News {...newsOf(entry, now)} />
          </p>
        </Part>
      )}
      <Part title={standingHeading(entry, now)}>
        <Stands entry={entry} now={now} />
      </Part>
      <Do entry={entry} picked={picked} {...acts} />
      {!wide && reading}
      <Branch pull={pull} now={now} />
    </>
  );
  const onMouseDown = useRestFocus(onRest);
  return (
    <aside className="kd-pull-panel" aria-label={pull.title} tabIndex={-1} onMouseDown={onMouseDown}>
      <header>
        <span className="kd-pull-author" data-you={pull.group === "yours" || undefined}>
          <Avatar name={pull.author.name} avatar={pull.author.avatar} />
        </span>
        <strong>{pull.group === "yours" ? "You" : shortName(pull.author.name)}</strong>
        <span className="kd-list-place" title={pull.repository}>
          {pull.repository}
        </span>
        <span className="kd-list-number">{numberOf(pull)}</span>
        <a className="kd-button" data-variant="quiet" href={pull.url} target="_blank" rel="noreferrer">
          {hostOf(pull)} ↗
        </a>
      </header>
      <div className="kd-pull-part">
        <h2>
          {pull.title}
          <HelpMark part={helpOf(entry, acts.step)} />
        </h2>
        {acts.linkedTo && <LinkedBox {...acts.linkedTo} />}
        <Does pull={pull} />
      </div>
      <Tasks pull={pull} />
      {wide ? (
        <div className="kd-pull-columns">
          <div>{parts}</div>
          <div>{reading}</div>
        </div>
      ) : (
        parts
      )}
    </aside>
  );
}

/** The panel while no pull request is picked but a line that stands for several: what they are, and its button. */
export function GroupPanel(props: {
  /** The group's name on the list. */
  over: string;
  title: string;
  note: string;
  pulls: readonly InboxPull[];
  now: number;
  onRest: () => void;
  /** Its primary button, which ↵ on the line does too. */
  action: string;
  onAction: () => void;
}) {
  const { over, title, note, pulls, now, onRest, action, onAction } = props;
  const onMouseDown = useRestFocus(onRest);
  const age = (created: string) => {
    const span = ageOf(Math.max(0, now - Date.parse(created)));
    return span === "now" ? "just opened" : `opened ${span} ago`;
  };
  return (
    <aside className="kd-pull-panel" aria-label={title} tabIndex={-1} onMouseDown={onMouseDown}>
      <header>
        <h3 className="kd-pulls-caps">{over}</h3>
      </header>
      <div className="kd-pull-part">
        <h2>{title}</h2>
        <p className="kd-pulls-note">{note}</p>
      </div>
      <div className="kd-pull-part">
        <Button variant="primary" kbd="↵" onClick={onAction}>
          {action}
        </Button>
      </div>
      <Part title={`Pull requests, ${pulls.length}`}>
        <ul className="kd-pull-group-list">
          {pulls.map((pull) => (
            <li key={keyOf(pull)}>
              <span className="kd-pull-group-row">
                <span className="kd-pull-group-title">{pull.title}</span>
                <span className="kd-list-number">{numberOf(pull)}</span>
              </span>
              <span className="kd-pulls-note">
                {shortName(pull.author.name)} · {pull.repository} · {age(pull.created)}
              </span>
            </li>
          ))}
        </ul>
      </Part>
    </aside>
  );
}
