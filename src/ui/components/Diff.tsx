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
}

export function FileRow({ status, name, path, adds, dels, viewed, changed, onToggleViewed }: FileRowProps) {
  return (
    <div className="kd-file">
      <input type="checkbox" aria-label={`Viewed ${path ?? name}`} checked={viewed} onChange={onToggleViewed} />
      <span className="kd-file-status">{status}</span>
      <span className="kd-file-name">{name}</span>
      {changed && <span className="kd-pill kd-file-changed">changed</span>}
      <span className="kd-file-count" data-kind="add">
        +{adds}
      </span>
      <span className="kd-file-count" data-kind="del">
        −{dels}
      </span>
    </div>
  );
}
