import type { Chapter, InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { ReactNode } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { GeneratedGroup, STATUS } from "../review/FileList.js";
import { isGenerated } from "../review/generated.js";
import { byFolder } from "./tree.js";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** A chapter's length as its row says it: about how many minutes, or "skim". */
const lengthOf = (c: Chapter) => (c.minutes > 0 ? `${c.minutes} min` : "skim");

type Props = {
  pull: InboxPull;
  /** The files shown, in Claude's order, the generated ones last. */
  files: FileDiff[];
  /** Claude's chapters from its first read; null without one. */
  chapters: Chapter[] | null;
  /** The open chapter, by index: it is expanded, and the others fold. */
  at: number;
  onAt: (at: number) => void;
  isViewed: (f: FileDiff) => boolean;
  onToggle: (f: FileDiff) => void;
  /** The files Claude has a suggested comment on that is still to add or discard. */
  suggested: ReadonlySet<string>;
  seen: number;
  split: boolean;
  onSplit: (split: boolean) => void;
  /** What narrowed the files (a chapter, two pushes), and the way back to all of them. */
  narrowed: { label: string; onAll: () => void } | null;
  /** A click on a file: go to it in the diffs. */
  onPick: (path: string) => void;
  /** Ask Claude about this PR, at the column's foot; below 960px it is a sheet of its own. */
  ask: ReactNode;
};

/**
 * The review's left column (board V-PR, plan RX7): the files by Claude's chapters, then by folder, the generated ones
 * folded at the end, and how many you have viewed. A click goes to the file.
 */
export function Walkthrough(props: Props) {
  const { pull, files, chapters, at, onAt, isViewed, onToggle, suggested, seen, split, onSplit } = props;
  const { narrowed, onPick, ask } = props;
  const read = pull.firstRead?.state === "read" ? pull.firstRead.read : null;
  const why = new Map(read?.order.map((o) => [o.path, o.why]));
  const toReview = files.filter((f) => !isGenerated(f));
  const generated = files.filter(isGenerated);
  const inChapter = (c: Chapter) => toReview.filter((f) => c.paths.includes(f.path));
  const shown = (chapters ?? []).filter((c) => inChapter(c).length > 0);
  const loose = toReview.filter((f) => !chapters?.some((c) => c.paths.includes(f.path)));
  // Narrowed to other files (a chapter read, a range of pushes), the open chapter may list none: open the first that does.
  const open = shown.find((c) => chapters?.indexOf(c) === at) ?? shown[0];

  const row = (f: FileDiff) => (
    // On the row, so V finds the file from its viewed box as well as from its name.
    <li key={f.path} className="kd-pull-tree-file" data-path={f.path}>
      <input type="checkbox" aria-label={`Viewed ${f.path}`} checked={isViewed(f)} onChange={() => onToggle(f)} />
      <button
        type="button"
        className="kd-pull-tree-go"
        title={why.get(f.path) ? `${f.path}: ${why.get(f.path)}` : f.path}
        onClick={() => onPick(f.path)}
      >
        <span className="kd-file-status">{STATUS[f.status]}</span>
        <span className="kd-pull-tree-name">{nameOf(f.path)}</span>
        {suggested.has(f.path) && (
          <span className="kd-pull-tree-dot" role="img" aria-label="Claude suggests a comment here" />
        )}
        <span className="kd-pull-counts">
          {f.added > 0 && <span data-kind="add">+{f.added}</span>}
          {f.removed > 0 && <span data-kind="del">−{f.removed}</span>}
        </span>
      </button>
    </li>
  );
  const folders = (list: FileDiff[]) =>
    byFolder(list).map(({ label, files: inFolder }) => (
      // biome-ignore lint/a11y/useSemanticElements: a group of the tree's rows, not a form, which a fieldset would say.
      <div key={label} className="kd-pull-tree-folder" role="group" aria-label={label || "Top folder"}>
        {label && <h4 className="kd-review-folder">{label}</h4>}
        <ul>{inFolder.map(row)}</ul>
      </div>
    ));

  return (
    <nav className="kd-pull-walk" aria-label="Changed files">
      <h3 className="kd-pull-walk-head">
        {read && <Spark size={12} />}
        {read ? "Suggested order" : "Files"}
      </h3>
      {narrowed && (
        <p className="kd-pull-walk-chapter">
          {narrowed.label}
          <Button variant="quiet" onClick={narrowed.onAll}>
            All files
          </Button>
        </p>
      )}
      <div className="kd-pull-tree">
        {shown.map((c) => {
          const i = chapters?.indexOf(c) ?? 0;
          const done = inChapter(c).every(isViewed);
          return (
            // biome-ignore lint/a11y/useSemanticElements: a group of the tree's rows, not a form, which a fieldset would say.
            <div key={c.title} className="kd-pull-tree-chapter" role="group" aria-label={c.title}>
              <button type="button" className="kd-pull-tree-head" aria-expanded={c === open} onClick={() => onAt(i)}>
                <StatusRing state={done ? "done" : "idle"} size={14} />
                <span className="kd-pull-tree-title">
                  {i + 1} · {c.title}
                </span>
                <span className="kd-pull-tree-size">{lengthOf(c)}</span>
              </button>
              {c === open && folders(inChapter(c))}
            </div>
          );
        })}
        {folders(loose)}
      </div>
      <GeneratedGroup files={generated}>{folders(generated)}</GeneratedGroup>
      <p className="kd-pull-walk-count">
        {seen} of {toReview.length} files viewed
      </p>
      <span className="kd-pull-walk-foot">
        <fieldset className="kd-review-scopes">
          <legend className="kd-sr-only">Layout</legend>
          {([false, true] as const).map((on) => (
            <button
              key={String(on)}
              type="button"
              aria-pressed={split === on}
              className="kd-review-scope"
              onClick={() => onSplit(on)}
            >
              {on ? "Split" : "Unified"}
            </button>
          ))}
        </fieldset>
        <a className="kd-button" data-variant="quiet" href={pull.url} target="_blank" rel="noreferrer">
          Open in Azure DevOps ↗
        </a>
      </span>
      {ask}
    </nav>
  );
}
