// An open pull request (plan PL3): under its row on the list's columns, or beside the list in a wide window.

import type { InboxPull, WorkItem } from "@moonvane/azure-devops/protocol";
import { BookOpen, Check, ExternalLink, GitBranch } from "lucide-react";
import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { Avatar } from "./Avatar.js";
import { newsOf, policyLines, readLine, reviewersOf, saysOf, stoppedBy, yourComments } from "./detail.js";
import { Bars } from "./FoundCells.js";
import { closerLook } from "./found.js";
import type { NextStep } from "./NextStep.js";
import { keyOf, type NextPull, shortName } from "./next.js";
import { VOTES, VoteMark } from "./PullList.js";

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

/** What it does, in a sentence, and what to do about it. `picked`: its row has the keys, so ↵ is its main button's. */
function Says({ entry, picked, ...acts }: { entry: NextPull; picked: boolean } & Acts) {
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

/** Who has voted, what the policies say, and where it is, a line each; its branch where there is room. */
function Facts({ pull, branch }: { pull: InboxPull; branch: boolean }) {
  const items = "error" in pull.about ? [] : pull.about.workItems;
  const yours = pull.group === "yours" ? null : yourComments(pull);
  // Said only when there is little else to go by: elsewhere the row's empty column is enough.
  const unread = pull.firstRead?.state === "failed";
  return (
    <ul className="kd-pull-facts">
      {reviewersOf(pull).map((r) => (
        <li key={r.id}>
          <Avatar name={r.name} avatar={r.avatar} />
          <span className="kd-pull-fact">
            {r.called}
            {r.required && ", required"}
          </span>
          <span className="kd-pull-voted">{VOTES[r.vote]}</span>
          <VoteMark vote={r.vote} />
        </li>
      ))}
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
      {unread && !("error" in pull.checks) && pull.checks.build === "none" && (
        <li>
          <StatusRing state="idle" size={14} />
          <span className="kd-pull-fact">No build on this branch</span>
        </li>
      )}
      {yours && (
        <li data-tone={yours.failed ? "error" : undefined}>
          <StatusRing state={yours.failed ? "error" : "idle"} size={14} />
          <span className="kd-pull-fact">{yours.text}</span>
        </li>
      )}
      {"error" in pull.stats && (
        <li title={pull.stats.error}>
          <StatusRing state="idle" size={14} />
          <span className="kd-pull-fact">Couldn't count the changes</span>
        </li>
      )}
      {items.map((item) => (
        <li key={item.id}>
          <BookOpen aria-hidden="true" />
          <WorkItemLink pull={pull} item={item} />
        </li>
      ))}
      {unread && !("error" in pull.about) && items.length === 0 && (
        <li>
          <BookOpen aria-hidden="true" />
          <span className="kd-pull-fact">No linked task</span>
        </li>
      )}
      {branch && (
        <li>
          <GitBranch aria-hidden="true" />
          <span className="kd-pull-branch" title={pull.source}>
            {pull.source}
          </span>
          into {pull.target}, {pull.repository}
        </li>
      )}
      <li>
        <ExternalLink aria-hidden="true" />
        <a href={pull.url} target="_blank" rel="noreferrer">
          Open in Azure DevOps
        </a>
      </li>
    </ul>
  );
}

/** The open row's body, on the list's columns. */
export function PullBody({ entry, picked, ...acts }: { entry: NextPull; picked: boolean } & Acts) {
  return (
    <>
      <Says entry={entry} picked={picked} {...acts} />
      <News entry={entry} />
      <Facts pull={entry.pull} branch={false} />
    </>
  );
}

/** The picked pull request beside the list, with Claude's reading order, which there is room for. */
export function PullPanel({ entry, picked, ...acts }: { entry: NextPull; picked: boolean } & Acts) {
  const { pull } = entry;
  const order = pull.firstRead?.state === "read" ? pull.firstRead.read.order : [];
  return (
    <aside className="kd-pull-panel" aria-label={pull.title}>
      <header className="kd-pull-panel-head">
        <Avatar name={pull.author.name} avatar={pull.author.avatar} />
        <h2>{pull.title}</h2>
        <span className="kd-list-number">!{pull.id}</span>
      </header>
      <div className="kd-pull-panel-main">
        <Says entry={entry} picked={picked} {...acts} />
        <div className="kd-pull-panel-columns">
          <div className="kd-pull-panel-story">
            <News entry={entry} />
            {order.length > 0 && (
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
          <Facts pull={pull} branch />
        </div>
      </div>
    </aside>
  );
}
