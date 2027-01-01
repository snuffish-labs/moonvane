// The view for making a template (plan LB11, board LB-make-view): one draft, with its steps, its source and what it asks
// for at the left over the talk with Claude, and its picture at the right. The draft's session is the same draft and the
// same talk, laid out the other way around.

import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TemplateDraftsBridge } from "../../../shared/ipc.js";
import type { TemplateDraft } from "../../../shared/templates.js";
import { Button } from "../../../ui/components/Button.js";
import { type KeyHint, KeysFooter } from "../../../ui/components/KeysFooter.js";
import { isAside, layerOpen } from "../../../ui/sheet-open.js";
import { isKey, useKeys } from "../../bound-keys.js";
import { errorText } from "../../error-text.js";
import { modKey } from "../../keys.js";
import type { SessionViews } from "../../session/session-views.js";
import { NameAndSave } from "../../surface/SaveTemplateButton.js";
import { shortPath } from "../../window/sessions.js";
import { type Drew, draftTitle } from "../read-drafts.js";
import { BeforeMistake, type Bench, BenchSide, fixOf, NothingDrawn, Picture, SourceSays, useBench } from "./bench.js";
import "./make.css";
import { ViewSteps } from "./Steps.js";
import { Talk } from "./Talk.js";
import { Segments, TryWith } from "./TryWith.js";

/** What making a template takes of the window. */
export type Maker = {
  drafts: TemplateDraftsBridge;
  views: SessionViews;
  /** The folder you were last in, where a talk that begins works; null before there is one. */
  folder: string | null;
  pickFolder: () => Promise<string | null>;
  /** Shows a session. */
  onSession: (id: string) => void;
  /** The key that shows a session from anywhere, ⌘1 to ⌘9; undefined for one without. */
  keyOf: (id: string) => string | undefined;
  /** Says what went wrong once the view is gone. */
  notice: (text: string) => void;
};

const SIDES = [
  ["steps", "Steps"],
  ["source", "Source"],
  ["asks", "What it asks for"],
] as const;

/** The folder Claude works in when a talk begins: the one you were last in, or another you pick. */
function useFolder(maker: Maker) {
  const [picked, setPicked] = useState<string | null>(null);
  const pick = async (): Promise<string | null> => {
    const to = await maker.pickFolder();
    if (to !== null) setPicked(to);
    return to;
  };
  return { folder: picked ?? maker.folder, last: picked === null, pick };
}
type Folder = ReturnType<typeof useFolder>;

/** Whether you left the view: what it began goes on, and has no place there to say how it ended. */
function useGone() {
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  return gone;
}

/** Where Claude will work, with the way to another folder. */
function WorksIn({ folder, last, pick, onError }: Folder & { onError: (why: string) => void }) {
  const change = () => void pick().catch((err: unknown) => onError(`Couldn't pick a folder: ${errorText(err)}`));
  return (
    <div className="kd-make-folder">
      <p>
        {folder === null
          ? "Pick the folder Claude works in. It can use that project's macros and tokens."
          : `Claude works in ${shortPath(folder)}${last ? ", the folder you were last in," : ""} and can use its macros and tokens.`}
      </p>
      <Button variant="quiet" onClick={change}>
        {folder === null ? "Pick a folder" : "Another folder"}
      </Button>
    </div>
  );
}

type Acts = { ask: (() => void) | null; save: (() => void) | null; leave: () => void };

/** Whether a press is the view's: made in it, or on what the window holds it in while nothing in it has the focus. */
const isOurs = (e: KeyboardEvent, view: HTMLElement): boolean =>
  !(e.defaultPrevented || e.isComposing || isAside(view) || layerOpen(view)) &&
  e.target instanceof Node &&
  (view.contains(e.target) || e.target.contains(view));

/** What a press does; undefined when it is none of the view's keys, null when that can't be done now. */
function actOn(e: KeyboardEvent, { ask, save, leave }: Acts): (() => void) | null | undefined {
  if (e.key === "Escape") return leave;
  if (isKey(e, "library.save")) return save;
  return e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && !e.repeat ? ask : undefined;
}

/** The view's keys, wherever in it the focus is, also in a field of it. */
function useMakeKeys(view: { current: HTMLElement | null }, acts: Acts) {
  const latest = useRef(acts);
  latest.current = acts;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const act = view.current && isOurs(e, view.current) ? actOn(e, latest.current) : undefined;
      if (act === undefined) return;
      e.preventDefault();
      act?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);
}

/** The view's two halves and its keys. */
function Layout(props: {
  view: { current: HTMLDivElement | null };
  title: string;
  meta: string;
  left: ReactNode;
  divider: ReactNode;
  right: ReactNode;
  hints: readonly KeyHint[];
}) {
  const { view, title, meta, left, divider, right, hints } = props;
  return (
    <div ref={view} className="kd-make">
      <section className="kd-library-main kd-make-bench" aria-label="Make a template">
        {left}
      </section>
      {divider}
      <aside className="kd-library-panel" aria-label="Picture">
        <h2 className="kd-library-panel-title">{title}</h2>
        <p className="kd-library-panel-meta">{meta}</p>
        {right}
      </aside>
      <KeysFooter className="kd-library-foot" hints={hints} />
    </div>
  );
}

/**
 * A new template, before you have said what it shows (picture 5-A). What you write is a draft as soon as you ask, or
 * leave: no way out of here asks about it.
 */
export function NewTemplate(props: {
  maker: Maker;
  mac: boolean;
  divider: ReactNode;
  /** The draft there is now, and why its talk didn't begin, if so. */
  onDraft: (id: string, failed: string | null) => void;
  onLeave: () => void;
}) {
  const { maker, mac, divider, onDraft, onLeave } = props;
  const [words, setWords] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const folder = useFolder(maker);
  const view = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus(), []);

  /** What you wrote and no draft has yet, for when the view goes. */
  const unkept = useRef("");
  const gone = useGone();
  const ask = async () => {
    const cwd = folder.folder ?? (await folder.pick());
    if (cwd === null || gone.current) return;
    unkept.current = "";
    const id = await maker.drafts.start(words).catch((err: unknown) => {
      unkept.current = words;
      throw err;
    });
    const failed = await maker.drafts.talk(id, cwd).then(
      () => null,
      (err: unknown) => `Couldn't begin the talk with Claude: ${errorText(err)}`,
    );
    if (!gone.current) onDraft(id, failed);
    else if (failed) maker.notice(`${failed}. The draft is in the Library's Drafts.`);
  };
  const onAsk = () => {
    setAsking(true);
    setError(null);
    ask()
      .catch((err: unknown) => {
        const why = `Couldn't start the draft: ${errorText(err)}`;
        if (gone.current) maker.notice(why);
        else setError(why);
      })
      .finally(() => setAsking(false));
  };
  const { drafts, notice } = maker;
  const leaving = useRef({ drafts, notice });
  leaving.current = { drafts, notice };
  useEffect(
    () => () => {
      const text = unkept.current;
      unkept.current = "";
      if (text.trim() === "") return;
      const { drafts, notice } = leaving.current;
      drafts.start(text).catch((err: unknown) => notice(`Couldn't keep what you wrote as a draft: ${errorText(err)}`));
    },
    [],
  );
  const can = words.trim() !== "" && !asking;
  useMakeKeys(view, { ask: can ? onAsk : null, save: null, leave: onLeave });
  return (
    <Layout
      view={view}
      title="New template"
      meta="A draft, not saved yet"
      divider={divider}
      hints={[
        [[modKey(mac, "↵")], "ask Claude"],
        [["Esc"], "finish later"],
      ]}
      left={
        <>
          <h2 className="kd-library-panel-head">New template · a draft, kept as you go</h2>
          <div className="kd-make-card">
            <ViewSteps described={false} drawn={false} />
            <textarea
              ref={box}
              className="kd-make-describe"
              rows={5}
              aria-label="Say what the template should show"
              placeholder="Say what the template should show"
              value={words}
              readOnly={asking}
              onChange={(e) => {
                setWords(e.target.value);
                unkept.current = e.target.value;
              }}
            />
            <WorksIn {...folder} onError={setError} />
          </div>
          {error && (
            <p className="kd-library-error" role="alert">
              {error}
            </p>
          )}
          <div className="kd-library-actions">
            <span className="kd-library-actions-gap" />
            <Button variant="quiet" kbd="Esc" onClick={onLeave}>
              Finish later
            </Button>
            <Button variant="primary" kbd={modKey(mac, "↵")} disabled={!can} onClick={onAsk}>
              Ask
            </Button>
          </div>
        </>
      }
      right={<NothingDrawn title="Nothing is drawn yet" />}
    />
  );
}

/** The open session that makes the draft `id`; null while there is none. */
function useOpen(views: SessionViews, id: string) {
  const sessions = useSyncExternalStore(views.subscribe, views.getSnapshot);
  const snap = sessions.find((s) => s.info.makes === id);
  return snap ? { snap, client: views.client(snap.info.id) } : null;
}

/** The talk of a draft, which goes on in its session: what you write for it here, and what sends it there. */
function useTalk(maker: Maker, bench: Bench, folder: Folder, failed: string | null) {
  const { drafts, views, onSession } = maker;
  const { draft, source } = bench;
  const [words, setWords] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState(failed);
  const box = useRef<HTMLTextAreaElement>(null);
  const gone = useGone();
  const open = useOpen(views, draft.id);
  const begins = draft.folder === null && !open;
  /** Does `act` with the draft's session, which has the draft as it is here. One at a time; what fails is said at the box. */
  const withSession = (what: string, act: (id: string) => Promise<void> | void) => {
    if (asking) return;
    setAsking(true);
    setError(null);
    const go = async () => {
      const cwd = draft.folder ?? folder.folder ?? (await folder.pick());
      if (cwd === null) return;
      await source.flush();
      await act(await drafts.talk(draft.id, cwd));
    };
    go()
      .catch((err: unknown) => {
        const why = `Couldn't ${what}: ${errorText(err)}`;
        if (gone.current) maker.notice(why);
        else setError(why);
      })
      .finally(() => setAsking(false));
  };
  const ask = (message: string) =>
    withSession("ask Claude", async (id) => {
      if (message.trim() !== "") await views.sendWhenRunning(id, message);
      setWords((was) => (was === message ? "" : was));
    });
  return {
    ...{ box, words, setWords, asking, error, setError, open, begins, ask },
    can: !asking && (words.trim() !== "" || begins),
    show: () => withSession("show it as a session", (id) => (gone.current ? undefined : onSession(id))),
    /** Puts the start of a message in the box, for you to go on with. */
    write: (start: string) => {
      setWords((was) => (was.trim() === "" ? start : `${was.trimEnd()}\n${start}`));
      box.current?.focus();
    },
  };
}

/** The view on a draft. */
export function MakeTemplate(props: {
  maker: Maker;
  draft: TemplateDraft;
  drew: Drew | undefined;
  mac: boolean;
  divider: ReactNode;
  /** Why the talk didn't begin, from before there was a draft to say it on. */
  failed: string | null;
  onLeave: () => void;
  onSaved: (said: string) => void;
}) {
  const { maker, draft, drew, mac, divider, failed, onLeave, onSaved } = props;
  const chips = useKeys(mac);
  const folder = useFolder(maker);
  const bench = useBench(maker.drafts, draft, drew, maker.notice);
  const talk = useTalk(maker, bench, folder, failed);
  const [side, setSide] = useState<(typeof SIDES)[number][0]>("steps");
  const [saving, setSaving] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  const { source, surface, data, drawn, empty, mistakes } = bench;
  const { words, asking, open } = talk;
  const cwd = draft.folder ?? folder.folder;
  const numbered = open ? maker.keyOf(open.snap.info.id) : undefined;
  useMakeKeys(view, {
    ask: talk.can ? () => talk.ask(words) : null,
    save: surface ? () => setSaving(true) : null,
    leave: onLeave,
  });
  return (
    <Layout
      view={view}
      title={draftTitle(draft)}
      meta={empty ? "A draft, not saved yet" : "A draft, not saved yet · follows the source as you type"}
      divider={divider}
      hints={[
        [[modKey(mac, "↵")], "ask Claude"],
        [[chips("library.save")], "name and save"],
        ...(side === "source" ? [[[modKey(mac, "Z")], "undo"] as const] : []),
        [["Esc"], "finish later"],
      ]}
      left={
        <>
          <header className="kd-make-head">
            <h2 className="kd-library-panel-head">New template · a draft, kept as you go</h2>
            <Segments label="Show" value={side} choices={SIDES} onPick={setSide} />
          </header>
          <BenchSide {...{ side, bench }} strip onChange={talk.write} onName={() => setSaving(true)} />
          <SourceSays bench={bench} />
          <Talk
            {...{ words, asking, mac }}
            maker={open}
            asked={draft.asked}
            box={talk.box}
            onWords={talk.setWords}
            offers={mistakes.slice(0, 1).map((one) => fixOf(one, source.text))}
            onAsk={talk.ask}
            begins={talk.begins}
            error={talk.error}
            onSession={talk.show}
          />
          {talk.begins && <WorksIn {...folder} onError={talk.setError} />}
          <div className="kd-library-actions">
            <span className="kd-library-actions-gap" />
            <Button variant="quiet" kbd="Esc" onClick={onLeave}>
              Finish later
            </Button>
            <Button variant="secondary" {...(numbered && { kbd: numbered })} disabled={asking} onClick={talk.show}>
              Show as a session
            </Button>
            <NameAndSave
              {...{ cwd, surface, data, onSaved }}
              save={async (as) => {
                await source.flush();
                return maker.drafts.save(draft.id, cwd, as);
              }}
              open={saving}
              onOpen={setSaving}
              variant="primary"
              align="end"
              kbd={chips("library.save")}
            />
          </div>
        </>
      }
      right={
        <>
          {drawn && !empty && <TryWith drawn={drawn} set={bench.set} onSet={bench.setSet} />}
          <BeforeMistake bench={bench} />
          <Picture bench={bench} />
        </>
      }
    />
  );
}
