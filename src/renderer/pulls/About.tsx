import type { InboxPull, WorkItem } from "@moonvane/azure-devops/protocol";
import { type ReactNode, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import { ageOf } from "../clock.js";
import { Folded } from "../find/unfold.js";
import { ItemLink } from "../linked.js";
import { useWrittenBack } from "../written.js";
import { onGitHub } from "./host.js";

/** A longer description opens with its first lines, so it doesn't push the review off the page. */
const LINES = 10;
const CHARS = 600;

/** The first whole lines of a long description, or all of a short one. */
function openingOf(description: string): string {
  const kept: string[] = [];
  let chars = 0;
  for (const line of description.split("\n")) {
    chars += line.length;
    if (kept.length > 0 && (kept.length === LINES || chars > CHARS)) break;
    kept.push(line);
  }
  return kept.join("\n").trimEnd();
}

/** What is left after the opening. One that ends inside a code block goes on inside it. */
function restOf(text: string, opening: string): string {
  const fences = opening.match(/^ {0,3}(```|~~~).*$/gm) ?? [];
  const rest = text.slice(opening.length);
  return fences.length % 2 === 1 ? `${fences.at(-1)}${rest}` : rest;
}

/** A part of the Overview's text: a rule, its name at the left edge as on a work item's page, and what it holds. */
export function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="kd-overview-part" aria-label={name}>
      <h3 className="kd-pulls-caps">{name}</h3>
      <div className="kd-overview-held">{children}</div>
    </section>
  );
}

/** Names with their values, as a work item's facts. */
export function Facts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className="kd-overview-facts">
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The author's own description of the pull request, as they wrote it. */
export function Description({ pull }: { pull: InboxPull }) {
  // Whole when you come back to a link in it, which may stand in what is cut off.
  const back = useWrittenBack();
  const [all, setAll] = useState(back !== null);
  const { about } = pull;
  const text = "error" in about ? "" : about.description;
  const opening = openingOf(text);
  return (
    <Part name="Description">
      {text && (
        <p className="kd-overview-by">
          Written by {pull.author.name}
          {opening !== text && (
            <Button variant="quiet" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? "Show less" : "Show all"}
            </Button>
          )}
        </p>
      )}
      {"error" in about ? (
        <p className="kd-pulls-error">Couldn't read the description: {about.error}</p>
      ) : text ? (
        <>
          <CommentMarkdown source={all ? text : opening} />
          {!all && opening !== text && (
            <Folded open={false} onUnfold={() => setAll(true)}>
              {() => <CommentMarkdown source={restOf(text, opening)} />}
            </Folded>
          )}
        </>
      ) : (
        <p className="kd-pulls-note">{pull.author.name} wrote no description.</p>
      )}
    </Part>
  );
}

/** A work item linked to the pull request; its number alone when its title couldn't be read. */
export function WorkItemLink({ pull, item }: { pull: InboxPull; item: WorkItem }) {
  const { organization, project } = pull;
  if (item.url)
    return (
      <a className="kd-pull-link" href={item.url} target="_blank" rel="noreferrer">
        #{item.id} {item.title}
      </a>
    );
  const at = [organization, project, "_workitems", "edit", String(item.id)].map(encodeURIComponent);
  return (
    <ItemLink item={{ organization, ...item }} url={`https://dev.azure.com/${at.join("/")}`} on={pull}>
      #{item.id}
      {item.title && ` ${item.title}`}
    </ItemLink>
  );
}

/** The pull request's facts in Azure DevOps: its work items, branches, age and tags. */
export function Details({ pull, now }: { pull: InboxPull; now: number }) {
  const { about } = pull;
  const age = ageOf(Math.max(0, now - Date.parse(pull.created)));
  const items = "error" in about ? [] : about.workItems;
  const facts: [string, ReactNode][] = [
    [
      "Branch",
      <>
        <code>{pull.source}</code> into <code>{pull.target}</code>
      </>,
    ],
    ["Opened", age === "now" ? "just now" : `${age} ago`],
  ];
  if (items.length > 0)
    facts.unshift(["Part of", items.map((item) => <WorkItemLink key={item.id} pull={pull} item={item} />)]);
  if (pull.tags.length > 0) facts.push(["Tags", pull.tags.join(", ")]);
  return (
    <Part name="Details">
      <Facts facts={facts} />
      {"error" in about && (
        <p className="kd-pulls-error">
          Couldn't read the {onGitHub(pull) ? "issues" : "work items"}: {about.error}
        </p>
      )}
      {"titlesError" in about && about.titlesError && (
        <p className="kd-pulls-error">
          Couldn't read the work items' titles: {about.titlesError}. A token needs Work Items (Read) for them.
        </p>
      )}
    </Part>
  );
}
