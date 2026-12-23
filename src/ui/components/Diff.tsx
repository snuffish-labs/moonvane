import type { CSSProperties, ReactNode } from "react";
import { Found } from "./Found.js";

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
  status: "A" | "M" | "D";
  name: string;
  /** The places in the name of the letters the list's filter found. */
  found?: ReadonlySet<number> | undefined;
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
  onToggleViewed: () => void;
  /** A click on the row, beside its checkbox: go to the file in the diffs. */
  onPick: () => void;
}

export function FileRow(props: FileRowProps) {
  const { status, name, found, path, title, adds, dels, viewed, changed, suggested, onToggleViewed, onPick } = props;
  return (
    <div className="kd-file">
      <input type="checkbox" aria-label={`Viewed ${path}`} checked={viewed} onChange={onToggleViewed} />
      <button type="button" className="kd-file-go" title={title} onClick={onPick}>
        <span className="kd-file-status">{status}</span>
        <span className="kd-file-name">
          <Found text={name} at={found} />
        </span>
        {changed && <span className="kd-pill kd-file-changed">changed</span>}
        {suggested && <span className="kd-file-suggested" role="img" aria-label="Claude suggests a comment here" />}
        <span className="kd-file-counts">
          {adds > 0 && <span data-kind="add">+{adds}</span>}
          {dels > 0 && <span data-kind="del">−{dels}</span>}
        </span>
      </button>
    </div>
  );
}
