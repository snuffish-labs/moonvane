import type { CSSProperties, ReactNode } from "react";

export type CodeRole = "keyword" | "tag" | "component" | "attr" | "string" | "number" | "punct" | "comment";

/** One syntax-coloured token in a diff line. */
export function Code({ kind, children }: { kind: CodeRole; children: string }) {
  return (
    <span className="kd-code" data-kind={kind}>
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

const signs = { add: ["+", "added"], del: ["−", "removed"], ctx: [" ", ""] } as const;

/** On what holds a file's diff lines: room for the longest number among them, up to `last`, so their code lines up. */
export function numbersTo(last: number): CSSProperties {
  return last > 999 ? ({ "--gutter-number": `${String(last).length}ch` } as CSSProperties) : {};
}

/** A 20px mono row. Added and removed lines say so in words for screen readers, not only by colour. */
export function DiffLine({ kind, oldNo, newNo, wholeFile, children }: DiffLineProps) {
  const [sign, word] = signs[kind];
  return (
    <div className="kd-diff-line" data-kind={kind} data-whole-file={wholeFile || undefined}>
      <span className="kd-diff-no">{oldNo}</span>
      <span className="kd-diff-no">{newNo}</span>
      <span className="kd-diff-sign" aria-hidden="true">
        {sign}
      </span>
      {word && <span className="kd-sr-only">{word}: </span>}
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
