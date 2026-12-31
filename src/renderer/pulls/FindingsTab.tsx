// The Findings tab of a pull request's review (plan RV2, board RV-report): the whole report of each review skill, one
// finding at a time with its lines and the comment its author would get.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { ShortcutId } from "../../shared/default-keys.js";
import type { ReviewReport } from "../../shared/findings.js";
import { Button } from "../../ui/components/Button.js";
import { DraftActs } from "../../ui/components/Comment.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { actOf } from "../bound-keys.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import { ageOf } from "../clock.js";
import { HelpMark } from "../help/HelpMark.js";
import { FIELDS } from "../keys.js";
import { SeverityTag } from "../parts/SeverityTag.js";
import { Facts, sureOf } from "../review/Finding.js";
import { LIST, useSidePanel } from "../review/panels.js";
import { FindingRows, type Handling } from "./FindingsList.js";
import type { FoundComment } from "./findings.js";
import { suggestionKey } from "./handled-suggestions.js";
import { LinesAt } from "./LinesAt.js";
import { Twin } from "./Suggestions.js";

/** J and K move, ↵ opens the finding in Files, and A, E and X do what they do on its card. */
export function FindingsTab(props: {
  pull: InboxPull;
  reports: readonly ReviewReport[];
  found: readonly FoundComment[];
  /** The pull request's changes; null until they are read. */
  files: readonly FileDiff[] | null;
  handling: Handling;
  /** The finding it opens on: the one gone to last in Files. */
  first: string | null;
  now: number;
  onFiles: (c: FoundComment) => void;
}) {
  const { pull, reports, found, files, handling, first, now, onFiles } = props;
  const [picked, setPicked] = useState(first);
  const root = useRef<HTMLElement>(null);
  const list = useSidePanel(root, LIST);
  useEffect(() => root.current?.focus(), []);
  const isLeft = (c: FoundComment) => handling.answerOf(c) === null;
  const current = found.find((c) => suggestionKey(c) === picked) ?? found.find(isLeft) ?? found[0];
  const at = current ? found.indexOf(current) : -1;
  const pick = (c: FoundComment | undefined) => c && setPicked(suggestionKey(c));
  // The next one that is left, once this one is handled.
  const goOn = () => pick([...found.slice(at + 1), ...found.slice(0, at)].find(isLeft) ?? current);
  const shown = current && handling.open(current);
  const acts = shown && {
    onAdd: () => {
      if (shown.acts.onAdd()) goOn();
    },
    onEdit: shown.acts.onEdit,
    onDiscard: () => {
      shown.acts.onDiscard();
      goOn();
    },
  };
  const keys: Record<string, () => void> = {
    j: () => pick(found[at + 1]),
    k: () => pick(found[at - 1]),
    enter: () => current && onFiles(current),
  };
  const byShortcut: Partial<Record<ShortcutId, () => void>> =
    acts && current && isLeft(current)
      ? { "pull.addSuggestion": acts.onAdd, "pull.editSuggestion": acts.onEdit, "pull.discard": acts.onDiscard }
      : {};
  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as Element;
    if (target.closest(e.key === "Enter" ? `${FIELDS}, a, button` : FIELDS)) return;
    const plain = !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
    const act = actOf(e.nativeEvent, byShortcut);
    // A held key would go on to findings you haven't read.
    const does = act ? !e.repeat && act : plain && keys[e.key.toLowerCase()];
    if (!act && !does) return;
    e.preventDefault();
    e.stopPropagation();
    if (does) does();
  };
  return (
    <section
      ref={root}
      className="kd-threads kd-findings-tab"
      style={list.style}
      aria-label="Findings tab"
      tabIndex={-1}
      data-view-focus=""
      onKeyDown={onKeyDown}
    >
      <nav className="kd-threads-list" aria-label="Findings">
        {reports.map((r) => (
          <p key={r.by} className="kd-threads-meta">
            {r.by} · {agoOf(Math.max(0, now - Date.parse(r.at)))} · {r.findings.filter((f) => f.verified).length}{" "}
            verified
            {r.commit !== pull.head && " · before the latest push"}
          </p>
        ))}
        <FindingRows
          {...{ found, handling, onFiles }}
          current={current ? suggestionKey(current) : null}
          onPick={(c) => pick(c)}
        />
        {found.length === 0 && <EmptyState scene="calm" line="The review found nothing to change." />}
      </nav>
      {list.divider}
      {current && shown && acts && (
        <OneFinding
          key={suggestionKey(current)}
          {...{ pull, shown, acts }}
          of={current}
          place={`${at + 1} of ${found.length}`}
          files={files}
          answer={handling.answerOf(current)}
          onFiles={() => onFiles(current)}
        />
      )}
    </section>
  );
}

/** "just now", "12 min ago", "3h ago". */
function agoOf(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  return minutes < 60 ? `${minutes} min ago` : `${ageOf(ms)} ago`;
}

const ANSWERED = { added: "You added it to your review.", discarded: "You discarded it." } as const;

function OneFinding(props: {
  pull: InboxPull;
  of: FoundComment;
  /** Which of the findings it is, such as "1 of 6". */
  place: string;
  files: readonly FileDiff[] | null;
  shown: ReturnType<Handling["open"]>;
  acts: { onAdd: () => void; onEdit: () => void; onDiscard: () => void };
  answer: ReturnType<Handling["answerOf"]>;
  onFiles: () => void;
}) {
  const { pull, of, place, files, shown, acts, answer, onFiles } = props;
  const { finding, path, line, twin } = of;
  const folders = path.split("/");
  const name = folders.pop();
  const isOld = of.head !== pull.head;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the box its comment is changed in
    <section
      className="kd-threads-open kd-finding"
      aria-label={finding.title}
      data-suggestion={suggestionKey(of)}
      tabIndex={-1}
      onKeyDown={shown.onKeyDown}
    >
      <p className="kd-finding-top">
        <SeverityTag of={finding.severity} />
        {sureOf(finding)}
        <span className="kd-listed-end">{place}</span>
      </p>
      <h2 className="kd-finding-title">
        {finding.title}
        <HelpMark part="review.findings" />
      </h2>
      <Facts finding={finding} look={(words) => <CommentMarkdown source={words} />} />
      {twin && <Twin of={twin} />}
      <article className="kd-finding-file">
        <header className="kd-finding-file-head">
          <span className="kd-finding-path">
            {folders.map((f) => `${f} › `)}
            <b>{name}</b>
          </span>
          <Button variant="quiet" kbd="↵" onClick={onFiles}>
            Open in Files
          </Button>
        </header>
        {isOld ? (
          <p className="kd-threads-meta">Line {line}, as it was before the latest push.</p>
        ) : (
          <LinesAt
            file={files?.find((f) => f.path === path)}
            line={line}
            removed={false}
            reach={3}
            otherwise={
              <p className="kd-threads-meta">
                Line {line}
                {files && " isn't among the lines this pull request changes"}.
              </p>
            }
          />
        )}
      </article>
      <h3 className="kd-pulls-caps">The comment {pull.author.name.split(" ")[0]} would get</h3>
      {shown.words}
      {answer === null ? (
        <DraftActs add="primary" {...acts} />
      ) : (
        <p className="kd-threads-meta" role="status">
          {ANSWERED[answer]}
        </p>
      )}
    </section>
  );
}
