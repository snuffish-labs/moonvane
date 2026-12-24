import type { CSSProperties, ReactNode } from "react";
import { CutName, fileNameCut } from "./CutName.js";
import { Spark } from "./Spark.js";
import { StatusRing } from "./StatusRing.js";

export type CodeRole =
  | "keyword"
  | "function"
  | "type"
  | "attr"
  | "string"
  | "number"
  | "operator"
  | "property"
  | "parameter"
  | "tag"
  | "punct"
  | "comment"
  | "doc";

/** One syntax-coloured token; `inside` says it is in a comment or a string, whatever its role. */
export function Code({
  kind,
  inside,
  children,
}: {
  kind: CodeRole;
  inside?: "comment" | "string" | undefined;
  children: string;
}) {
  return (
    <span className="kd-code" data-kind={kind} data-inside={inside}>
      {children}
    </span>
  );
}

interface DiffLineProps {
  kind: "add" | "del" | "ctx";
  oldNo?: number | undefined;
  newNo?: number | undefined;
  /** The line is in a file that is all added or all removed: its bar and gutter mark it, not a row tint. */
  wholeFile?: boolean;
  children: ReactNode;
}

/** On what holds a file's diff lines: room for the longest number among them, up to `last`, so their code lines up. */
export function numbersTo(last: number): CSSProperties {
  return last > 999 ? ({ "--gutter-number": `${String(last).length}ch` } as CSSProperties) : {};
}

/**
 * A 20px mono row. Its numbers and sign are drawn by the CSS, not text, so the cursor and a selection never go into them;
 * it also says added and removed in words for screen readers, not only by colour.
 */
export function DiffLine({ kind, oldNo, newNo, wholeFile, children }: DiffLineProps) {
  return (
    <div
      className="kd-diff-line"
      data-kind={kind}
      data-whole-file={wholeFile || undefined}
      data-old={oldNo}
      data-new={newNo}
    >
      <code className="kd-diff-code">{children}</code>
    </div>
  );
}

interface FileRowProps {
  status: "added" | "deleted" | "modified" | "renamed";
  name: string;
  /** The places in the name of the letters the list's filter found. */
  found?: ReadonlySet<number> | undefined;
  /** What a renamed file was called. */
  oldName?: string | undefined;
  /** The whole path, for the checkbox's name. */
  path: string;
  /** What the row says on hover: the path, and where the file came from or why it is read here. */
  title: string;
  adds: number;
  dels: number;
  viewed: boolean;
  /** The file changed after it was marked viewed. */
  changed: boolean;
  /** Claude suggests a comment on the file. */
  suggested?: boolean | undefined;
  /** The file is the one in view in the diffs. */
  current?: boolean | undefined;
  /** How many comments are on it: your drafts, and the threads still open. */
  comments: number;
  onToggleViewed: () => void;
  /** A click on the row, beside its ring: go to the file in the diffs. */
  onPick: () => void;
}

/** A modified file has no letter: most are, so it would say nothing. */
const LETTER = { added: "A", deleted: "D", modified: "", renamed: "R" } as const;

/** What is on a file: Claude's Spark when it suggests a comment, and how many comments there are. */
function FileMarks({ suggested, comments }: { suggested: boolean; comments: number }) {
  const talk = comments === 1 ? "1 comment" : `${comments} comments`;
  const says = [suggested && "Claude suggests a comment", comments > 0 && talk].filter(Boolean).join(", ");
  if (says === "") return null;
  return (
    <span className="kd-file-marks" title={says} role="img" aria-label={says}>
      {suggested && <Spark size={12} />}
      {comments > 0 && (
        <span className="kd-file-talk">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2.5 3h11v8H7.5l-3 2.5V11h-2z" />
          </svg>
          {comments}
        </span>
      )}
    </span>
  );
}

/** One file of a review's list: its viewed ring, its name, then in columns at the right what is on it and how it changed. */
export function FileRow(props: FileRowProps) {
  const { status, name, found, oldName, path, title, adds, dels, viewed, changed, suggested = false, comments } = props;
  const { current, onToggleViewed, onPick } = props;
  return (
    <div className="kd-file" data-status={status} data-viewed={viewed || undefined}>
      <span className="kd-file-viewed">
        <input
          type="checkbox"
          aria-label={`Viewed ${path}`}
          title={viewed ? "Viewed" : changed ? "Changed since you viewed it" : "Not viewed"}
          checked={viewed}
          onChange={onToggleViewed}
        />
        <StatusRing state={viewed ? "done" : changed ? "waiting" : "idle"} size={12} />
      </span>
      <button type="button" className="kd-file-go" title={title} aria-current={current || undefined} onClick={onPick}>
        <CutName
          name={name}
          cut={fileNameCut(name)}
          found={found}
          after={
            oldName && (
              <span className="kd-file-from" role="img" aria-label={`renamed from ${oldName}`}>
                ← {oldName}
              </span>
            )
          }
        />
        <FileMarks suggested={suggested} comments={comments} />
        <span className="kd-file-counts">
          {adds > 0 && <span data-kind="add">+{adds}</span>}
          {dels > 0 && <span data-kind="del">−{dels}</span>}
        </span>
        <span className="kd-file-status" title={status} role="img" aria-label={status}>
          {LETTER[status]}
        </span>
      </button>
    </div>
  );
}
