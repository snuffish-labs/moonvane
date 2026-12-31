import type { PullIteration, PullThread, PushRange, PushRead } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { Spark } from "../../ui/components/Spark.js";
import { isKey, useKeys } from "../bound-keys.js";
import { ageOf } from "../clock.js";
import { errorText } from "../error-text.js";
import { HelpMark } from "../help/HelpMark.js";
import type { HelpPart } from "../help/parts.js";
import { typing } from "../keys.js";
import { LIST, type Panel, useSidePanel } from "../review/panels.js";
import { stateOf } from "./open-threads.js";
import { ChangedSince, changedSince } from "./Threads.js";
import { endKey } from "./tab-keys.js";

/** Claude's read of a push while it comes, once it has, or why it couldn't. */
export type PushReading =
  { state: "idle" } | { state: "reading" } | { state: "read"; read: PushRead } | { state: "error"; message: string };

/** Asks for Claude's read of `range` (main asks Claude once per range), again only when the range changes. */
export function usePushRead(
  read: ((range: PushRange) => Promise<PushRead>) | null,
  range: PushRange | null,
): PushReading {
  const [reading, setReading] = useState<PushReading>({ state: "idle" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: ask again only for another range, not a new `read`.
  useEffect(() => {
    if (!read || !range) {
      setReading({ state: "idle" });
      return;
    }
    let current = true;
    setReading({ state: "reading" });
    read(range).then(
      (value) => current && setReading({ state: "read", read: value }),
      (err: unknown) => current && setReading({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [range?.from, range?.to]);
  return reading;
}

/** A range Claude can read: MoonVane's copy of the branch is at the latest push, so only one that ends there. */
const upToLatest = (range: PushRange | null, pushes: PullIteration[]) =>
  range && range.to === pushes.at(-1)?.id ? range : null;

/** The last push against the one before it, or against the target branch when it is the only one. */
export function lastRange(pushes: PullIteration[]): PushRange | null {
  const last = pushes.at(-1)?.id;
  return last === undefined ? null : { from: pushes.at(-2)?.id ?? 0, to: last };
}

/** Claude's note on what a push changed (board PRD-Iterations), as it comes. */
function PushNote({ reading }: { reading: PushReading }) {
  if (reading.state === "idle")
    return <p className="kd-pulls-note">Claude reads only up to the latest push, which is what its copy holds.</p>;
  return (
    <section className="kd-push-note" aria-label="What this push changed">
      <p className="kd-push-note-head">
        <Spark size={12} />
        <b>Claude</b>
        <span className="kd-threads-meta">what this push changed · read only</span>
      </p>
      {reading.state === "reading" && <p className="kd-pulls-note">Claude is reading this push.</p>}
      {reading.state === "error" && (
        <p className="kd-pulls-error" role="alert">
          Claude couldn't read this push: {reading.message}
        </p>
      )}
      {reading.state === "read" && <p className="kd-push-note-text">{reading.read.summary}</p>}
    </section>
  );
}

/** The range the tab opens on: from the push you reviewed when a newer one came, else from the target branch. */
export function startRange(pushes: PullIteration[]): PushRange | null {
  const last = pushes.at(-1)?.id;
  if (last === undefined) return null;
  const reviewed = pushes.find((p) => p.reviewed)?.id;
  return { from: reviewed !== undefined && reviewed < last ? reviewed : 0, to: last };
}

/** "Anna L. pushed 3 commits", or "opened the PR" for the first push. */
const whatOf = (p: PullIteration) =>
  p.id === 1
    ? `${p.author} opened the PR`
    : `${p.author} pushed ${p.commits.length === 1 ? "1 commit" : `${p.commits.length} commits`}`;

type FilesReading = { state: "reading" } | { state: "read"; files: FileDiff[] } | { state: "error"; message: string };

/** The files that changed over the range, with their line counts. */
function FilesChanged({ files, since }: { files: FilesReading; since: string }) {
  return (
    <section className="kd-pull-part-files" aria-label="Files changed">
      <h3 className="kd-pulls-caps">Files changed since {since}</h3>
      {files.state === "reading" && <p className="kd-pulls-note">Reading what changed…</p>}
      {files.state === "error" && (
        <p className="kd-pulls-error" role="alert">
          Couldn't read what changed: {files.message}
        </p>
      )}
      {files.state === "read" && (
        <ul>
          {files.files.map((f) => (
            <li key={f.path}>
              <span className="kd-pull-part-path">
                {f.path}
                <span className="kd-pull-counts">
                  {f.added > 0 && <span data-kind="add">+{f.added}</span>}
                  {f.removed > 0 && <span data-kind="del">−{f.removed}</span>}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Gives the tab the focus as it opens, unless you have left the view while the pushes were read. On your own pull
 * request a click on a tab leaves the focus with the view, so a tab that has it is being stepped with the arrows.
 */
function useTakesFocus(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const at = document.activeElement;
    const view = root.current?.closest(".kd-review");
    const stepping = view?.matches(".kd-yours") && at?.matches('[role="tab"]');
    if (at === document.body || (view?.contains(at) && !stepping)) root.current?.focus();
  }, [root]);
}

/**
 * The Iterations tab of a pull request's review (board PRD-Iterations, plan M3 IT2): its pushes newest first with the
 * two compared, FROM and TO, beside the picked push: its commits, and for TO the files changed since FROM and the
 * threads on them. J and K move, F and T set FROM and TO, ↵ opens FROM → TO in Files, and `pull.everyChange` all the changes.
 */
export function IterationsTab(props: {
  pushes: PullIteration[];
  target: string;
  now: number;
  threads: PullThread[];
  /** What changed from one push to another, as the review's files. */
  changes: (range: PushRange) => Promise<FileDiff[]>;
  /** Files, showing what changed in `range`, or every change for null. */
  onOpen: (range: PushRange | null) => void;
  /** Claude's read of a push against another (PC3); null for your own, which it doesn't read. */
  pushRead: ((range: PushRange) => Promise<PushRead>) | null;
  /** The range it opens on. */
  start?: PushRange | null;
  /** What help says of the pushes: a review's, or your own. */
  help: HelpPart;
  /** The panel that sizes the list. */
  panel?: Panel;
  /** Settings › Vim's Wrap at the ends. */
  wrap?: boolean;
}) {
  const { pushes, target, now, threads, changes, onOpen, pushRead, help, panel = LIST, wrap = false } = props;
  const chips = useKeys();
  const [range, setRange] = useState(() => props.start ?? startRange(pushes));
  const reading = usePushRead(pushRead, pushRead && upToLatest(range, pushes));
  const [picked, setPicked] = useState(range?.to ?? 0);
  const root = useRef<HTMLElement>(null);
  const pendingG = useRef(false);
  const list = useSidePanel(root, panel);
  useTakesFocus(root);
  const reviewed = pushes.find((p) => p.reviewed)?.id;
  const last = pushes.at(-1)?.id;
  const newest = [...pushes].reverse();
  const open = pushes.find((p) => p.id === picked);
  // The range, on the push it ends at.
  const compared = range?.to === picked ? range : null;

  const [files, setFiles] = useState<FilesReading>({ state: "reading" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again only for another range, not a new `changes`.
  useEffect(() => {
    if (!range) return;
    let current = true;
    setFiles({ state: "reading" });
    changes(range).then(
      (read) => current && setFiles({ state: "read", files: read }),
      (err: unknown) => current && setFiles({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [range]);

  // The rows J and K move through: the pushes newest first, then the target branch (0).
  const ids = [...newest.map((p) => p.id), 0];
  const stepBy = (by: 1 | -1) => {
    const at = ids.indexOf(picked);
    const next = wrap ? (at + by + ids.length) % ids.length : Math.min(ids.length - 1, Math.max(0, at + by));
    setPicked(ids[next] ?? picked);
  };
  /** What F and T do from a push, and whether they can: FROM stands before TO. */
  const setEnd = (end: keyof PushRange, id: number) => range && setRange({ ...range, [end]: id });
  const can = { from: (id: number) => range && id < range.to, to: (id: number) => range && id > range.from };
  const menuOf = (id: number) => {
    const end = (which: "from" | "to", label: string, key: string) => ({
      label,
      ...(id === picked && { keys: key }),
      disabled: !can[which](id) || range?.[which] === id,
      onSelect: () => setEnd(which, id),
    });
    return [[end("from", "Compare from here", "F"), end("to", "Compare to here", "T")]];
  };
  const keys: Record<string, () => void> = {
    j: () => stepBy(1),
    k: () => stepBy(-1),
    arrowdown: () => stepBy(1),
    arrowup: () => stepBy(-1),
    home: () => setPicked(ids[0] ?? picked),
    end: () => setPicked(ids.at(-1) ?? picked),
    f: () => can.from(picked) && setEnd("from", picked),
    t: () => can.to(picked) && setEnd("to", picked),
    enter: () => onOpen(range),
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (
      endKey(
        e,
        pendingG,
        () => setPicked(ids[0] ?? picked),
        () => setPicked(ids.at(-1) ?? picked),
      )
    )
      return;
    const target = e.target as Element;
    const key = e.key.toLowerCase();
    const plain = !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
    const every = isKey(e.nativeEvent, "pull.everyChange");
    const act = every ? () => onOpen(null) : plain ? keys[key] : undefined;
    // Push rows are buttons, so clicking one focuses it: only skip shortcuts while typing, and keep Enter for action
    // buttons and links outside the push list.
    if (!act || typing(e.target) || (key === "enter" && target.closest("a, button:not(.kd-pushes-row)"))) return;
    act();
    e.preventDefault();
    e.stopPropagation();
  };

  const ends = (id: number) =>
    range?.to === id ? (
      <span className="kd-pulls-tag" data-end="to">
        TO
      </span>
    ) : range?.from === id ? (
      <span className="kd-pulls-tag" data-end="from">
        FROM
      </span>
    ) : null;
  const touched = files.state === "read" ? new Set(files.files.map((f) => f.path)) : new Set<string>();
  const onFiles = threads.filter((t) => t.path !== null && touched.has(t.path));
  return (
    <section
      ref={root}
      className="kd-threads"
      style={list.style}
      aria-label="Iterations tab"
      tabIndex={-1}
      data-view-focus=""
      onKeyDown={onKeyDown}
    >
      <nav className="kd-threads-list" aria-label="Pushes">
        <h3 className="kd-pulls-caps">
          Pushes, newest first
          <HelpMark part={help} />
        </h3>
        <ol className="kd-iterations">
          {newest.map((p) => (
            <ContextMenu
              key={p.id}
              render={<li />}
              className="kd-pushes-menu"
              top={{ kind: "none", label: `Iteration ${p.id}` }}
              groups={menuOf(p.id)}
            >
              <button
                type="button"
                className="kd-pushes-row"
                aria-current={p.id === picked || undefined}
                onClick={() => setPicked(p.id)}
              >
                <span className="kd-pushes-n">{p.id}</span>
                <span className="kd-pushes-text">
                  <span className="kd-pushes-title">Iteration {p.id}</span>
                  <span className="kd-pushes-story">{whatOf(p)}</span>
                  <span className="kd-threads-meta">
                    {p.created && ageOf(Math.max(0, now - Date.parse(p.created)))} ·{" "}
                    {p.files === 1 ? "1 file" : `${p.files} files`}
                  </span>
                  <span className="kd-iterations-tags">
                    {reviewed !== undefined && p.id > reviewed && (
                      <span className="kd-pulls-tag" data-group="updated">
                        new since your review
                      </span>
                    )}
                    {p.id === last && <span className="kd-pulls-tag">latest</span>}
                    {p.reviewed && <span className="kd-pulls-tag">you reviewed</span>}
                  </span>
                </span>
                {ends(p.id)}
              </button>
            </ContextMenu>
          ))}
          <ContextMenu
            render={<li />}
            className="kd-pushes-menu"
            top={{ kind: "none", label: target }}
            groups={menuOf(0)}
          >
            <button
              type="button"
              className="kd-pushes-row"
              aria-current={picked === 0 || undefined}
              onClick={() => setPicked(0)}
            >
              <span className="kd-pushes-n">·</span>
              <span className="kd-pushes-text">
                <span className="kd-pushes-title">{target}</span>
                <span className="kd-pushes-story">The base branch</span>
              </span>
              {ends(0)}
            </button>
          </ContextMenu>
        </ol>
        {range && (
          <div className="kd-iterations-compare">
            <p className="kd-threads-meta">
              Comparing {range.from === 0 ? target : range.from} → {range.to}
              {range.from !== 0 && range.from === reviewed && " · only what changed since you reviewed"}
            </p>
            <span className="kd-iterations-actions">
              <Button variant="primary" kbd="↵" onClick={() => onOpen(range)}>
                Open in Files
              </Button>
              <Button variant="quiet" kbd={chips("pull.everyChange")} onClick={() => onOpen(null)}>
                All changes
              </Button>
            </span>
          </div>
        )}
      </nav>
      {list.divider}
      {open && (
        <section className="kd-threads-open" aria-label={`Iteration ${open.id}`}>
          <header className="kd-threads-open-head">
            <h2 className="kd-pull-part-title">Iteration {open.id}</h2>
            <span className="kd-threads-meta">
              {open.author} · {open.created && ageOf(Math.max(0, now - Date.parse(open.created)))} ·{" "}
              {open.head.slice(0, 7)}
            </span>
          </header>
          {pushRead && compared && <PushNote reading={reading} />}
          <section className="kd-pull-part-files" aria-label="Commits">
            <h3 className="kd-pulls-caps">Commits · {open.commits.length}</h3>
            <ul>
              {open.commits.map((c) => (
                <li key={c.id}>
                  <code className="kd-iterations-sha">{c.id.slice(0, 7)}</code> {c.message}
                </li>
              ))}
            </ul>
          </section>
          {compared && (
            <FilesChanged files={files} since={compared.from === 0 ? target : `iteration ${compared.from}`} />
          )}
          {compared && onFiles.length > 0 && (
            <section className="kd-pull-part-files" aria-label="Threads on these files">
              <h3 className="kd-pulls-caps">Threads on these files</h3>
              <ul>
                {onFiles.map((t) => (
                  <li key={t.id}>
                    <span className="kd-pull-part-path">
                      {t.path}
                      {t.line !== null && `:${t.line}`} · {t.comments[0]?.author}
                    </span>
                    {changedSince(t, pushes) && <ChangedSince />}
                    <span className="kd-pulls-tag" data-status={t.status}>
                      {stateOf(t)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>
      )}
    </section>
  );
}
