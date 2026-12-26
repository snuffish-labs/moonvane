import type { InboxPull, WorkItem } from "@moonvane/azure-devops/protocol";
import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import { Folded } from "../find/unfold.js";
import { ItemLink } from "../linked.js";
import { ageOf } from "../window/sessions.js";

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

/** The author's own description of the pull request, as they wrote it. */
export function Description({ pull }: { pull: InboxPull }) {
  const [all, setAll] = useState(false);
  const { about } = pull;
  const text = "error" in about ? "" : about.description;
  const opening = openingOf(text);
  return (
    <section className="kd-overview-about" aria-label="Description">
      <header className="kd-overview-head">
        <h3 className="kd-pulls-caps">Description by {pull.author.name}</h3>
        {opening !== text && (
          <Button variant="quiet" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show less" : "Show all"}
          </Button>
        )}
      </header>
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
    </section>
  );
}

/** A work item linked to the pull request; its number alone when its title couldn't be read. */
export function WorkItemLink({ pull, item }: { pull: InboxPull; item: WorkItem }) {
  const { organization, project } = pull;
  const at = [organization, project, "_workitems", "edit", String(item.id)].map(encodeURIComponent);
  return (
    <ItemLink item={{ organization, ...item }} url={`https://dev.azure.com/${at.join("/")}`} on={pull}>
      #{item.id}
      {item.title && ` ${item.title}`}
    </ItemLink>
  );
}

/** The pull request's facts in Azure DevOps: its tags, branches, work items and age. */
export function Details({ pull, now }: { pull: InboxPull; now: number }) {
  const { about } = pull;
  const age = ageOf(Math.max(0, now - Date.parse(pull.created)));
  const items = "error" in about ? [] : about.workItems;
  return (
    <section className="kd-overview-details" aria-label="Details">
      <h3 className="kd-pulls-caps">Details</h3>
      {pull.tags.length > 0 && (
        <ul className="kd-pulls-read-tags" aria-label="Tags">
          {pull.tags.map((tag) => (
            <li key={tag} className="kd-pulls-tag">
              {tag}
            </li>
          ))}
        </ul>
      )}
      <p className="kd-overview-line">
        <code>{pull.source}</code> into <code>{pull.target}</code>
      </p>
      {items.map((item) => (
        <p key={item.id} className="kd-overview-line">
          <WorkItemLink pull={pull} item={item} />
        </p>
      ))}
      {"error" in about && <p className="kd-pulls-error">Couldn't read the work items: {about.error}</p>}
      {"titlesError" in about && about.titlesError && (
        <p className="kd-pulls-error">
          Couldn't read the work items' titles: {about.titlesError}. A token needs Work Items (Read) for them.
        </p>
      )}
      <p className="kd-threads-meta">{age === "now" ? "opened just now" : `opened ${age} ago`}</p>
    </section>
  );
}
