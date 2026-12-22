import { Fragment, type ReactNode } from "react";

const EXT = "tsx?|jsx?|mjs|cjs|cts|mts|json|md|ya?ml|css|html|sh|py|cs|sql|toml";

/**
 * A file or folder in a sentence: a path that ends in `/`, or a name with an extension code uses. Not part of a web
 * address, and not a product named like a file (Node.js).
 */
const PATH = new RegExp(
  `(?<![\\w/.:@-])(?![A-Z]\\w*\\.js\\b)(?:(?:~|\\.{1,2})?/)?(?:[\\w@.*-]+/)*(?:[\\w@.*-]+/(?=[\\s,;:)]|\\.?$)|[\\w@*-][\\w@.*-]*\\.(?:${EXT})(?![\\w-]))`,
  "g",
);

/** Whether all of `text` is one path: it ends in `/` or a code file's extension, or it is several folders deep. Not a date with slashes. */
export const isPath = (text: string): boolean =>
  !/^[\d/]+$/.test(text) &&
  /^(?:(?:~|\.{1,2})?\/)?[\w@.*-]+(?:\/[\w@.*-]+)*\/?$/.test(text) &&
  (/\/$|\/.+\//.test(text) || new RegExp(`[\\w@*-]\\.(?:${EXT})$`).test(text));

/** A long path breaks after a folder before it breaks inside a name; the dots that start it stay with what follows. */
const breakable = (path: string): ReactNode[] =>
  [...path.matchAll(/(?:^[~./]*)?[^/]+\/?/g)].map((part) => (
    <Fragment key={part.index}>
      {part.index > 0 && <wbr />}
      {part[0]}
    </Fragment>
  ));

/** Text with the paths in it set in the code font; the rest as it is. */
export function Prose({ text }: { text: string }): ReactNode {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(PATH)) {
    out.push(
      text.slice(at, m.index),
      <span key={m.index} className="kd-surf-path">
        {breakable(m[0])}
      </span>,
    );
    at = m.index + m[0].length;
  }
  return [...out, text.slice(at)];
}
