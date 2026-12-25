// What is said of the picked pull request (plan PV): in a panel beside the list, or under its row in a narrow view.

import type { InboxPull, Remark, Step, WorkItem } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Check, Users, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { errorText } from "../error-text.js";
import { useRestFocus } from "../list/rest-focus.js";
import { ageOf } from "../window/sessions.js";
import { Avatar } from "./Avatar.js";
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
import { foldOf } from "./lead.js";
import type { NextStep } from "./NextStep.js";
import { keyOf, NEXT_GROUPS, type NextGroup, type NextPull, shortName } from "./next.js";
import { hasNews, opensAuthorView } from "./place.js";
import { StepStory } from "./Steps.js";

const mac = navigator.userAgent.includes("Macintosh");

/** What ↵ does, in words. */
function opens({ pull, group }: NextPull): string {
  if (opensAuthorView(pull)) return "Work through comments";
  if (hasNews(pull)) return "Review what's new";
  return (group === "review" || group === "deps") && pull.viewed ? "Go on reviewing" : "Start review";
}

type Acts = {
  onReview: () => void;
  onWhole: () => void;
  onSelfReview: () => void;
  /** Has Claude read it once more; undefined where nothing can. */
  onReadAgain: (() => Promise<void>) | undefined;
  /** Whether R is Read again's: not while the list offers Try again, whose key it is. */
  readKey: boolean;
  step: NextStep;
};

/** Has Claude read a pull request again whose first read failed, and says why when it can't. */
function ReadAgain({ keyed, onReadAgain }: { keyed: boolean; onReadAgain: () => Promise<void> }) {
  const [refused, setRefused] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="secondary"
        // The list's R presses it.
        {...(keyed ? { kbd: "R", "data-read-again": "" } : {})}
        onClick={() => {
          setRefused(null);
          onReadAgain().catch((err: unknown) => setRefused(errorText(err)));
        }}
      >
        Read again
      </Button>
      {refused && (
        <span className="kd-pulls-error" role="alert">
          It couldn't be read again: {refused}
        </span>
      )}
    </>
  );
}

/** What it does, in a sentence. */
function Does({ pull }: { pull: InboxPull }) {
  const { by, text } = saysOf(pull);
  return (
    <div className="kd-pull-part">
      {by === "author" && pull.group !== "yours" && (
        <h3 className="kd-pulls-caps">{shortName(pull.author.name)} writes</h3>
      )}
      <p className="kd-pull-does">{text}</p>
    </div>
  );
}

/** What to do about it. `picked`: its row has the keys, so ↵ is its main button's. */
function Do({ entry, picked, ...acts }: { entry: NextPull; picked: boolean } & Acts) {
  const { onReview, onWhole, onSelfReview, onReadAgain, readKey, step } = acts;
  const { pull } = entry;
  const line = readLine(pull.firstRead);
  const first = typeof step === "string" ? null : step;
  return (
    <div className="kd-pull-part">
      <span className="kd-pulls-actions">
        {first && (
          <Button variant="primary" {...(picked ? { kbd: first.kbd } : {})} onClick={first.run}>
            {first.label}
          </Button>
        )}
        <Button variant={first ? "secondary" : "primary"} {...(picked ? { kbd: "↵" } : {})} onClick={onReview}>
          {opens(entry)}
        </Button>
        {hasNews(pull) && (
          <Button variant="secondary" {...(picked ? { kbd: "A" } : {})} onClick={onWhole}>
            Whole pull request
          </Button>
        )}
        {opensAuthorView(pull) && (
          <Button variant="secondary" onClick={onSelfReview}>
            Start review
          </Button>
        )}
        {pull.firstRead?.state === "failed" && onReadAgain && (
          <ReadAgain key={keyOf(pull)} keyed={picked && readKey} onReadAgain={onReadAgain} />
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
      {text}
    </Line>
  </li>
);

const LABELS: Record<Remark["kind"], string> = { bug: "Likely bug:", ask: "Worth asking:" };

/** How it stands, a line each. */
function Stands({ entry, children }: { entry: NextPull; children?: ReactNode }) {
  const stopped = stoppedBy(entry.pull);
  return (
    <ul className="kd-pull-lines">
      {children}
      {standingOf(entry).map(({ id, mark, lead, text, more }) => (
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

/** A linked work item in Azure DevOps; its number alone when its title couldn't be read. */
function WorkItemLink({ pull, item }: { pull: InboxPull; item: WorkItem }) {
  const project = `https://dev.azure.com/${encodeURIComponent(pull.organization)}/${encodeURIComponent(pull.project)}`;
  const words = `#${item.id}${item.title ? ` ${item.title}` : ""}`;
  return (
    <a href={`${project}/_workitems/edit/${item.id}`} target="_blank" rel="noreferrer" title={words}>
      {words}
    </a>
  );
}

/** The open row's body, where the list has the view to itself: what is new, how it stands and what to do about it. */
export function PullBody({ entry, picked, ...acts }: { entry: NextPull; picked: boolean } & Acts) {
  const { pull } = entry;
  const news = newsOf(entry);
  const look = closerLook(pull.firstRead);
  return (
    <div className="kd-pull-body">
      <Does pull={pull} />
      <Stands entry={entry}>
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
        Open in Azure DevOps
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
                {title}
                <code title={path}>{nameOf(path)}</code>
                {remark && (
                  <span className="kd-pull-remark" data-kind={remark.kind}>
                    <Line mark={<Bars kind={remark.kind} />} lead={LABELS[remark.kind]}>
                      {remark.text}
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

function TaskAndBranch({ pull, now }: { pull: InboxPull; now: number }) {
  const items = "error" in pull.about ? [] : pull.about.workItems;
  return (
    <Part title="Task and branch">
      {items.map((item) => (
        <WorkItemLink key={item.id} pull={pull} item={item} />
      ))}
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
        <Part title={newsOf(entry).heading}>
          <p>
            <News {...newsOf(entry)} />
          </p>
        </Part>
      )}
      <Part title={standingHeading(entry)}>
        <Stands entry={entry} />
      </Part>
      <Do entry={entry} picked={picked} {...acts} />
      {!wide && reading}
      <TaskAndBranch pull={pull} now={now} />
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
        <span className="kd-list-number" title={pull.repository}>
          !{pull.id} · {pull.repository}
        </span>
        <a className="kd-button" data-variant="quiet" href={pull.url} target="_blank" rel="noreferrer">
          Azure DevOps ↗
        </a>
      </header>
      <div className="kd-pull-part">
        <h2>{pull.title}</h2>
        <Does pull={pull} />
      </div>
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

/** Side-panel summary when a folded `Later` group row or a `Review N together` batch row is picked (`D9: 1`). */
export function GroupPanel(props: {
  group: NextGroup;
  entries: readonly NextPull[];
  batch?: readonly InboxPull[];
  now: number;
  onRest: () => void;
  onUnfold: () => void;
  onTogether: (pulls: InboxPull[]) => void;
}) {
  const { group, entries, batch, now, onRest, onUnfold, onTogether } = props;
  const onMouseDown = useRestFocus(onRest);
  const shown = batch ?? entries.map((e) => e.pull);
  const age = (created: string) => {
    const span = ageOf(Math.max(0, now - Date.parse(created)));
    return span === "now" ? "just opened" : span;
  };
  const groupTitle = NEXT_GROUPS.find((g) => g.group === group)?.title ?? group;
  const summary =
    !batch && (group === "others" || group === "deps" || group === "drafts") ? foldOf(group, [...entries], now) : null;
  const heading = batch ? `${batch.length} passed and can be reviewed in one go` : (summary?.title ?? groupTitle);
  const note = batch ? "Opens the first pull request and steps to the next after each vote." : summary?.note;
  return (
    <aside className="kd-pull-panel" aria-label={heading} tabIndex={-1} onMouseDown={onMouseDown}>
      <header>
        <h3 className="kd-pulls-caps">{batch ? "Dependency updates" : "Later"}</h3>
      </header>
      <div className="kd-pull-part">
        <h2>{heading}</h2>
        {note && <p className="kd-pulls-note">{note}</p>}
      </div>
      <div className="kd-pull-part">
        <Button variant="primary" kbd="↵" onClick={() => (batch ? onTogether([...batch]) : onUnfold())}>
          {batch ? `Review ${batch.length} together` : "Unfold group"}
        </Button>
      </div>
      <Part title={`Pull requests, ${shown.length}`}>
        <ul className="kd-pull-group-list">
          {shown.map((pull) => (
            <li key={keyOf(pull)}>
              <span className="kd-pull-group-row">
                <span className="kd-pull-group-title">{pull.title}</span>
                <span className="kd-list-number">!{pull.id}</span>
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
