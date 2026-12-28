import { Fragment, useRef, useState } from "react";
import { isTest, type Use, type UsedName } from "./used-in.js";

/** The files a name lists before the rest are a count. */
const FILES = 3;
/** The characters of a line that the rail has room for at its normal width. */
const FITS = 25;
/** How many stay before the name where a line that has it further on is cut. */
const KEPT = 4;

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** The uses by file, the file with the most first. */
function byFile(uses: readonly Use[]): [string, Use[]][] {
  const files = new Map<string, Use[]>();
  for (const u of uses) files.set(u.path, [...(files.get(u.path) ?? []), u]);
  return [...files].sort(([, a], [, b]) => b.length - a.length);
}

/** Each file's name without its ending, after its folder where two of them share it. */
function shortNames(paths: readonly string[]): Map<string, string> {
  const short = (path: string) => nameOf(path).replace(/(?<=.)\.[^.]+$/, "");
  return new Map(
    paths.map((path) => {
      const twice = paths.some((p) => p !== path && short(p) === short(path));
      const folder = nameOf(path.slice(0, Math.max(0, path.lastIndexOf("/"))));
      return [path, twice && folder ? `${folder}/${short(path)}` : short(path)];
    }),
  );
}

type Go = (path: string, line: number) => void;

/** A line of code cut so that the name it uses is in sight. */
function Line({ use, name, onGo }: { use: Use; name: string; onGo: Go }) {
  const text = use.text.trim();
  const at = text.search(new RegExp(`(?<![\\p{L}\\p{N}_$])${name.replace(/\$/g, "\\$")}(?![\\p{L}\\p{N}_$])`, "u"));
  const from = at + name.length > FITS ? Math.max(0, at - KEPT) : 0;
  return (
    <li>
      <button type="button" className="kd-used-line" title={text} onClick={() => onGo(use.path, use.line)}>
        <span className="kd-used-no">{use.line}</span>
        <code className="kd-used-code">
          {from > 0 && "…"}
          {text.slice(from, at)}
          <b>{name}</b>
          {text.slice(at + name.length)}
        </code>
      </button>
    </li>
  );
}

/** One name: the files that use it and how many test files do, or, opened, its lines of code by file. */
function Name({ name, uses, onGo }: UsedName & { onGo: Go }) {
  const [open, setOpen] = useState(false);
  const head = useRef<HTMLButtonElement>(null);
  const files = byFile(uses);
  const tests = files.filter(([path]) => isTest(path));
  const others = files.filter(([path]) => !isTest(path));
  const shown = others.slice(0, FILES);
  const short = shortNames(shown.map(([path]) => path));
  const more = others.length - shown.length;
  // The count that was pressed goes away with the list it stood in, so the name takes the focus.
  const openAll = () => {
    setOpen(true);
    head.current?.focus();
  };
  return (
    <li>
      <p className="kd-used-head">
        <button ref={head} type="button" className="kd-used-name" aria-expanded={open} onClick={() => setOpen(!open)}>
          {name}
        </button>
        <span className="kd-used-count">{counted(uses.length, "line")}</span>
      </p>
      {open ? (
        [...others, ...tests].map(([path, lines]) => (
          <Fragment key={path}>
            <p className="kd-used-file" title={path}>
              {nameOf(path)}
            </p>
            <ul className="kd-used-lines" aria-label={`${name} in ${path}`}>
              {lines.map((use) => (
                <Line key={use.line} use={use} name={name} onGo={onGo} />
              ))}
            </ul>
          </Fragment>
        ))
      ) : (
        <p className="kd-used-files">
          {shown.map(([path, [first]], i) => (
            <Fragment key={path}>
              {i > 0 && ", "}
              <button type="button" title={path} onClick={() => first && onGo(path, first.line)}>
                {short.get(path)}
              </button>
            </Fragment>
          ))}
          {more > 0 && (
            <>
              {" and "}
              <button type="button" onClick={openAll}>
                {more} more
              </button>
            </>
          )}{" "}
          <span className="kd-used-tests">
            {others.length > 0 && "· "}
            {tests.length > 0 ? (
              <button type="button" onClick={openAll}>
                {counted(tests.length, "test file")}
              </button>
            ) : (
              "no test"
            )}
          </span>
        </p>
      )}
    </li>
  );
}

/**
 * The context rail's *Used in this PR* (boards UP-names, UP-open and UP-one): what the file in view adds, who uses each
 * name on their added lines and whether a test does, `where` those lines are from. A file goes to its first use.
 */
export function UsedIn({ where, names, onGo }: { where: string; names: readonly UsedName[]; onGo: Go }) {
  const unused = names.filter((n) => n.uses.length === 0).map((n) => n.name);
  const left = unused.length - FILES;
  return (
    <section aria-label={`Used in ${where}`}>
      <h4 className="kd-pull-rail-head">Used in {where}</h4>
      <ul className="kd-used">
        {names
          .filter((n) => n.uses.length > 0)
          .map((n) => (
            <Name key={n.name} {...n} onGo={onGo} />
          ))}
        {unused.length > 0 && (
          <li>
            <p className="kd-used-name">
              {unused.slice(0, FILES).join(", ")}
              {left > 0 && ` and ${left} more`}
            </p>
            <p className="kd-pull-rail-text">In no other changed file</p>
          </li>
        )}
      </ul>
    </section>
  );
}
