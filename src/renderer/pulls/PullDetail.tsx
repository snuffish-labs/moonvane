// An open pull request (plan PL3): under its row on the list's columns, or beside the list in a wide window.

import type { InboxPull, Step, WorkItem } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { BookOpen, Check, ExternalLink, GitBranch } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { Avatar } from "./Avatar.js";
import { newsOf, notAnswered, policyLines, readLine, reviewersOf, saysOf, stoppedBy, yourComments } from "./detail.js";
import { Bars } from "./FoundCells.js";
import { closerLook, riskOf } from "./found.js";
import type { NextStep } from "./NextStep.js";
import { keyOf, type NextPull, shortName } from "./next.js";
import { VOTES, VoteMark } from "./PullList.js";
import { StepStory } from "./Steps.js";

const mac = navigator.userAgent.includes("Macintosh");

/**
 * Whether ↵ opens your own pull request's author view: unless its threads were read and none is left to work through
 * (issue 586), when ↵ starts the review a teammate's pull request gets.
 */
export const opensAuthorView = (pull: InboxPull) => pull.group === "yours" && pull.toWorkThrough !== 0;

/** Whether its author has pushed since your review, so ↵ shows only that. */
export const hasNews = (pull: InboxPull) => pull.group === "updated";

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
          onReadAgain().catch((err: unknown) => setRefused(err instanceof Error ? err.message : String(err)));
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

/** What it does, in a sentence, and what to do about it. `picked`: its row has the keys, so ↵ is its main button's. `link`: whether its way to Azure DevOps stands here. */
function Says({ entry, picked, link, ...acts }: { entry: NextPull; picked: boolean; link?: boolean } & Acts) {
  const { onReview, onWhole, onSelfReview, onReadAgain, readKey, step } = acts;
  const { pull } = entry;
  const { by, text } = saysOf(pull);
  const line = readLine(pull.firstRead);
  const failed = pull.firstRead?.state === "failed";
  const first = typeof step === "string" ? null : step;
  return (
    <div className="kd-pull-says">
      {by === "author" && pull.group !== "yours" && (
        <h3 className="kd-pulls-caps">{shortName(pull.author.name)} writes</h3>
      )}
      <p className="kd-pull-does">{text}</p>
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
        {failed && onReadAgain && <ReadAgain key={keyOf(pull)} keyed={picked && readKey} onReadAgain={onReadAgain} />}
        {link && (
          <a className="kd-button" data-variant="secondary" href={pull.url} target="_blank" rel="noreferrer">
            Open in Azure DevOps ↗
          </a>
        )}
      </span>
      {step && <p className="kd-pulls-note">{typeof step === "string" ? step : step.note}</p>}
      {line && <p className="kd-pulls-note">{line}</p>}
    </div>
  );
}

function News({ entry }: { entry: NextPull }) {
  const { heading, what, more } = newsOf(entry);
  const look = closerLook(entry.pull.firstRead);
  const stopped = stoppedBy(entry.pull);
  return (
    <div className="kd-pull-news">
      <h3 className="kd-pulls-caps">{heading}</h3>
      <p className="kd-pull-what">{what}</p>
      {more && <p className="kd-pulls-note">{more}</p>}
      {look && (
        <p className="kd-pull-look">
          <Bars kind={look.kind} />
          <span>
            <strong>{look.kind === "bug" ? "Likely bug:" : "Worth asking:"}</strong> {look.text}
          </span>
        </p>
      )}
      {stopped && (
        <p className="kd-pull-look">
          <Bars />
          <span>
            <strong>{stopped.label}</strong> {stopped.text}
          </span>
        </p>
      )}
    </div>
  );
}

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

const Reviewers = ({ pull }: { pull: InboxPull }) =>
  reviewersOf(pull).map((r) => (
    <li key={r.id}>
      <Avatar name={r.name} avatar={r.avatar} />
      <span className="kd-pull-fact">
        {r.called}
        {r.required && ", required"}
      </span>
      <span className="kd-pull-voted">{VOTES[r.vote]}</span>
      <VoteMark vote={r.vote} />
    </li>
  ));

/** Said only when there is little else to go by: elsewhere the row's empty column is enough. */
const isUnread = (pull: InboxPull) => pull.firstRead?.state === "failed";

/** Something that isn't known, or isn't there. */
const Idle = ({ children, why }: { children: ReactNode; why?: string }) => (
  <li title={why}>
    <StatusRing state="idle" size={14} />
    <span className="kd-pull-fact">{children}</span>
  </li>
);

function Checks({ pull }: { pull: InboxPull }) {
  return (
    <>
      {policyLines(pull.checks).map(({ id, state, text }) => (
        <li key={id} data-tone={state === "failed" ? "error" : undefined}>
          {state === "passed" ? (
            <Check aria-hidden="true" />
          ) : (
            <StatusRing state={state === "failed" ? "error" : "idle"} size={14} />
          )}
          <span className="kd-pull-fact">{text}</span>
        </li>
      ))}
      {isUnread(pull) && !("error" in pull.checks) && pull.checks.build === "none" && (
        <Idle>No build on this branch</Idle>
      )}
    </>
  );
}

const Uncounted = ({ pull }: { pull: InboxPull }) =>
  "error" in pull.stats && <Idle why={pull.stats.error}>Couldn't count the changes</Idle>;

function Tasks({ pull }: { pull: InboxPull }) {
  const items = "error" in pull.about ? [] : pull.about.workItems;
  return (
    <>
      {items.map((item) => (
        <li key={item.id}>
          <BookOpen aria-hidden="true" />
          <WorkItemLink pull={pull} item={item} />
        </li>
      ))}
      {isUnread(pull) && !("error" in pull.about) && items.length === 0 && (
        <li>
          <BookOpen aria-hidden="true" />
          <span className="kd-pull-fact">No linked task</span>
        </li>
      )}
    </>
  );
}

/** Who has voted, what the policies say, and where it is, a line each. */
function Facts({ pull }: { pull: InboxPull }) {
  const yours = pull.group === "yours" ? null : yourComments(pull);
  return (
    <ul className="kd-pull-facts">
      <Reviewers pull={pull} />
      <Checks pull={pull} />
      {yours && (
        <li data-tone={yours.failed ? "error" : undefined}>
          <StatusRing state={yours.failed ? "error" : "idle"} size={14} />
          <span className="kd-pull-fact">{yours.text}</span>
        </li>
      )}
      <Uncounted pull={pull} />
      <Tasks pull={pull} />
      <li>
        <ExternalLink aria-hidden="true" />
        <a href={pull.url} target="_blank" rel="noreferrer">
          Open in Azure DevOps
        </a>
      </li>
    </ul>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="kd-pulls-caps">{title}</h3>
    <ul className="kd-pull-facts">{children}</ul>
  </section>
);

/** Your comments on it, with the oldest that has no answer. */
function YourComments({ pull }: { pull: InboxPull }) {
  if (pull.group === "yours") return null;
  if ("error" in pull.comments)
    return (
      <Group title="Your comments">
        <li data-tone="error">
          <StatusRing state="error" size={14} />
          <span className="kd-pull-fact">Couldn't read the comments: {pull.comments.error}</span>
        </li>
      </Group>
    );
  const { all, answered } = pull.comments.yours;
  if (all === 0) return null;
  const waits = notAnswered(pull);
  return (
    <Group title={`Your comments, ${answered} of ${all} answered`}>
      {answered === all ? (
        <li>
          <StatusRing state="done" size={14} />
          <span className="kd-pull-fact">All of them are answered</span>
        </li>
      ) : (
        <Idle>{waits ?? `${all - answered} without an answer`}</Idle>
      )}
    </Group>
  );
}

/** The facts under headings of their own, where there is room. */
function Grouped({ pull }: { pull: InboxPull }) {
  const risk = riskOf(pull.firstRead);
  const look = closerLook(pull.firstRead);
  const reviewers = reviewersOf(pull);
  const checked = policyLines(pull.checks).length > 0 || isUnread(pull) || "error" in pull.stats;
  return (
    <div className="kd-pull-panel-facts">
      <YourComments pull={pull} />
      {risk && (
        <Group title="Risk">
          <li>
            <Bars {...(look && { kind: look.kind })} />
            <span className="kd-pull-fact">{risk}</span>
          </li>
        </Group>
      )}
      {checked && (
        <Group title="Checks">
          <Checks pull={pull} />
          <Uncounted pull={pull} />
        </Group>
      )}
      {reviewers.length > 0 && (
        <Group title="Reviewers">
          <Reviewers pull={pull} />
        </Group>
      )}
      <Group title="Task and branch">
        <Tasks pull={pull} />
        <li>
          <GitBranch aria-hidden="true" />
          <span className="kd-pull-branch" title={pull.source}>
            {pull.source}
          </span>
          into {pull.target}, {pull.repository}
        </li>
      </Group>
    </div>
  );
}

/** The open row's body, on the list's columns. */
export function PullBody({ entry, picked, ...acts }: { entry: NextPull; picked: boolean } & Acts) {
  return (
    <>
      <Says entry={entry} picked={picked} {...acts} />
      <News entry={entry} />
      <Facts pull={entry.pull} />
    </>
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
          (err: unknown) => current && setError(err instanceof Error ? err.message : String(err)),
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

/** The picked pull request beside the list, with Claude's walkthrough or, without one, its reading order. */
export function PullPanel({ entry, picked, ...props }: { entry: NextPull; picked: boolean } & Acts & ReadsPull) {
  const { diff, lines, ...acts } = props;
  const { pull } = entry;
  const read = pull.firstRead?.state === "read" ? pull.firstRead.read : null;
  const order = read?.order ?? [];
  const steps = read?.walk?.steps ?? [];
  return (
    <aside className="kd-pull-panel" aria-label={pull.title}>
      <header className="kd-pull-panel-head">
        <Avatar name={pull.author.name} avatar={pull.author.avatar} />
        <h2>{pull.title}</h2>
        <span className="kd-list-number">!{pull.id}</span>
      </header>
      <div className="kd-pull-panel-main">
        <Says entry={entry} picked={picked} link {...acts} />
        <div className="kd-pull-panel-columns">
          <div className="kd-pull-panel-story">
            {/* Of one to review, the row says why and the steps say the rest. */}
            {(steps.length === 0 || entry.group !== "review") && <News entry={entry} />}
            {steps.length > 0 && <Walked key={keyOf(pull)} {...{ pull, steps, diff, lines }} />}
            {steps.length === 0 && order.length > 0 && (
              <>
                <h3 className="kd-pulls-caps">Read in this order</h3>
                <ol className="kd-pulls-order" aria-label="Read in this order">
                  {order.map((o) => (
                    <li key={o.path}>
                      <span className="kd-pulls-order-path">{o.path}</span>
                      <span className="kd-pulls-note">{o.why}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
          <Grouped pull={pull} />
        </div>
      </div>
    </aside>
  );
}
