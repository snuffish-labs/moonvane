import type { CSSProperties, ReactNode } from "react";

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
  /** The whole path, for the checkbox's name, when `name` is only the file's name under its folder. */
  path?: string;
  adds: number;
  dels: number;
  viewed: boolean;
  /** The file changed after it was marked viewed. */
  changed: boolean;
  onToggleViewed: () => void;
  /** A click on the row, beside its checkbox: go to the file in the diffs. */
  onPick: () => void;
}

export function FileRow({ status, name, path, adds, dels, viewed, changed, onToggleViewed, onPick }: FileRowProps) {
  return (
    <div className="kd-file">
      <input type="checkbox" aria-label={`Viewed ${path ?? name}`} checked={viewed} onChange={onToggleViewed} />
      <button type="button" className="kd-file-go" title={path ?? name} onClick={onPick}>
        <span className="kd-file-status">{status}</span>
        <span className="kd-file-name">{name}</span>
        {changed && <span className="kd-pill kd-file-changed">changed</span>}
        <span className="kd-file-count" data-kind="add">
          +{adds}
        </span>
        <span className="kd-file-count" data-kind="del">
          −{dels}
        </span>
      </button>
    </div>
  );
}
