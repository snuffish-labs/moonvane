// The view for making a template (plan LB11, board LB-make-view): one draft, with its steps, its source and what it asks
// for at the left over the talk with Claude, and its picture at the right. The draft's session is the same draft and the
// same talk, laid out the other way around.

import type { ProviderId } from "@moonvane/core/protocol";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TemplateDraftsBridge } from "../../../shared/ipc.js";
import type { SaveAs, TemplateDraft } from "../../../shared/templates.js";
import { Button } from "../../../ui/components/Button.js";
import { type KeyHint, KeysFooter } from "../../../ui/components/KeysFooter.js";
import { isAside, layerOpen } from "../../../ui/sheet-open.js";
import { isKey, useKeys } from "../../bound-keys.js";
import { errorText } from "../../error-text.js";
import { modKey } from "../../keys.js";
import { providerName } from "../../parts/provider-badge.js";
import type { SessionViews } from "../../session/session-views.js";
import { NameAndSave } from "../../surface/SaveTemplateButton.js";
import { shortPath } from "../../window/sessions.js";
import { type Drew, draftTitle } from "../read-drafts.js";
import { fileOf } from "../shelves.js";
import { BeforeMistake, type Bench, BenchSide, fixOf, NothingDrawn, Picture, SourceSays, useBench } from "./bench.js";
import { type Change, ChangeFailed, CompareVersions, useChange } from "./change.js";
import "./make.css";
import { PreviewStart, StartFromButton, type StartPreview, type StartSources } from "./StartFrom.js";
import { ViewSteps } from "./Steps.js";
import { type AskOptions, Talk } from "./Talk.js";
import { Segments, TryWith } from "./TryWith.js";
import { useGone } from "./use-gone.js";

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
  /** The user's default provider for new template talks. */
  defaultProvider?: ProviderId | undefined;
};

const SIDES = [
  ["steps", "Steps"],
  ["source", "Source"],
  ["asks", "What it asks for"],
] as const;

const NO_SUB = () => () => undefined;

function useBusy(open: ReturnType<typeof useOpen>): boolean {
  return useSyncExternalStore(open ? open.client.subscribe : NO_SUB, () =>
    open ? open.client.getSnapshot().state.busy : false,
  );
}

/**
 * The folder the assistant works in when a talk begins: the project of the template it changes, `of`, else the one you were last
 * in, or another you pick.
 */
function useFolder(maker: Maker, of: TemplateDraft["of"]) {
  const its = of?.shelf === "project" ? of.folder : null;
  const [picked, setPicked] = useState<string | null>(null);
  const pick = async (): Promise<string | null> => {
    const to = await maker.pickFolder();
    if (to !== null) setPicked(to);
    return to;
  };
  const why = picked !== null ? "" : its === null ? ", the folder you were last in," : ", the template's project,";
  return { folder: picked ?? its ?? maker.folder, why, pick };
}
type Folder = ReturnType<typeof useFolder>;

/** Where the assistant will work, with the way to another folder. */
function WorksIn({
  folder,
  why,
  pick,
  provider,
  onError,
}: Folder & { provider?: ProviderId | undefined; onError: (why: string) => void }) {
  const change = () => void pick().catch((err: unknown) => onError(`Couldn't pick a folder: ${errorText(err)}`));
  const who = providerName(provider);
  return (
    <div className="kd-make-folder">
      <p>
        {folder === null
          ? `Pick the folder ${who} works in. It can use that project's macros and tokens.`
          : `${who} works in ${shortPath(folder)}${why} and can use its macros and tokens.`}
      </p>
      <Button variant="quiet" onClick={change}>
        {folder === null ? "Pick a folder" : "Another folder"}
      </Button>
    </div>
  );
}

type Acts = {
  ask: (() => void) | null | undefined;
  save: (() => void) | null;
  leave: () => void;
  focus?: (() => void) | undefined;
  stop?: (() => void) | undefined;
};

/** Whether a press is the view's: made in it, or on what the window holds it in while nothing in it has the focus. */
const isOurs = (e: KeyboardEvent, view: HTMLElement): boolean =>
  !(e.defaultPrevented || e.isComposing || isAside(view) || layerOpen(view)) &&
  e.target instanceof Node &&
  (view.contains(e.target) || e.target.contains(view));

/** What a press does; undefined when it is none of the view's keys, null when that can't be done now. */
function actOn(e: KeyboardEvent, { ask, save, leave, focus, stop }: Acts): (() => void) | null | undefined {
  if (e.key === "Escape") return leave;
  if (isKey(e, "library.save")) return save;
  if (focus && isKey(e, "session.message")) return focus;
  if (stop && isKey(e, "session.stop")) return stop;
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
  startFrom: StartSources;
  mac: boolean;
  divider: ReactNode;
  /** The draft there is now, and why its talk didn't begin, if so. */
  onDraft: (id: string, failed: string | null) => void;
  onLeave: () => void;
}) {
  const { maker, startFrom, mac, divider, onDraft, onLeave } = props;
  const provider = maker.defaultProvider;
  const who = providerName(provider);
  const [words, setWords] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<StartPreview | null>(null);
  const folder = useFolder(maker, null);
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
      (err: unknown) => `Couldn't begin the talk with ${who}: ${errorText(err)}`,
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
  const onStartPick = ({ title, dsl }: { title: string; dsl: string }) => {
    setAsking(true);
    setError(null);
    const asked = words.trim() || title;
    unkept.current = "";
    maker.drafts
      .start(asked)
      .then(async (id) => {
        await maker.drafts.write(id, dsl);
        if (!gone.current) onDraft(id, null);
      })
      .catch((err: unknown) => {
        unkept.current = words;
        const why = `Couldn't start from “${title}”: ${errorText(err)}`;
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
        [[modKey(mac, "↵")], `ask ${who}`],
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
            <WorksIn {...folder} provider={provider} onError={setError} />
          </div>
          {error && (
            <p className="kd-library-error" role="alert">
              {error}
            </p>
          )}
          <div className="kd-library-actions">
            <StartFromButton
              views={maker.views}
              sources={startFrom}
              hasDrawing={false}
              disabled={asking}
              onPreview={setPreview}
              onPick={onStartPick}
              onError={setError}
            />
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
      right={
        preview ? <PreviewStart preview={preview} /> : <NothingDrawn title="Nothing is drawn yet" provider={provider} />
      }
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
  const [focusSignal, setFocusSignal] = useState(0);
  const gone = useGone();
  const open = useOpen(views, draft.id);
  const provider = open?.snap.info.provider ?? maker.defaultProvider;
  const who = providerName(provider);
  const begins = draft.folder === null && !open;
  /**
   * Does `act` with the draft's session, which has the draft as it is here. One at a time; what fails is said at the box.
   * `asks` is what a talk begins with, in place of what the draft has.
   */
  const withSession = async (
    what: string,
    act: (id: string) => Promise<void> | void,
    asks?: string,
  ): Promise<boolean> => {
    if (asking) return false;
    setAsking(true);
    setError(null);
    try {
      const cwd = draft.folder ?? folder.folder ?? (await folder.pick());
      if (cwd === null) return false;
      await source.flush();
      await act(await drafts.talk(draft.id, cwd, asks));
      return true;
    } catch (err: unknown) {
      const why = `Couldn't ${what}: ${errorText(err)}`;
      if (gone.current) maker.notice(why);
      else setError(why);
      return false;
    } finally {
      setAsking(false);
    }
  };
  const ask = (message: string, options?: AskOptions): Promise<boolean> => {
    // A change to a template has nothing asked before its talk, which your words begin.
    const first = begins && draft.of !== null;
    const images = options?.images ?? [];
    const instead = options?.instead ?? false;
    const typed = options?.typed ?? message;
    return withSession(
      `ask ${who}`,
      async (id) => {
        if ((message.trim() !== "" || images.length > 0) && !first) {
          if (images.length > 0 || instead) await views.sendWhenRunning(id, message, images, instead);
          else await views.sendWhenRunning(id, message);
        }
        setWords((was) => (was === typed ? "" : was));
      },
      first ? message : undefined,
    );
  };
  return {
    ...{ focusSignal, words, setWords, asking, error, setError, open, begins, ask },
    focus: () => setFocusSignal((n) => n + 1),
    show: () => void withSession("show it as a session", (id) => (gone.current ? undefined : onSession(id))),
    /** Puts the start of a message in the box, for you to go on with. */
    write: (start: string) => {
      setWords((was) => (was.trim() === "" ? start : `${was.trimEnd()}\n${start}`));
      setFocusSignal((n) => n + 1);
    },
  };
}

/** What stands over the bench: what you are at, and that it is kept. */
function headOf({ of }: TemplateDraft, changed: boolean): string {
  if (!of) return "New template · a draft, kept as you go";
  return `Edit template · ${changed ? "changed, kept as a draft" : "nothing changed yet"}`;
}

/** What the picture is of, for a change that named no other data to try with. */
function LooksNow({ bench }: { bench: Bench }) {
  const { draft, drawn, mistakes } = bench;
  if (!draft.of || drawn?.others.length !== 0 || mistakes.length > 0) return null;
  return <h3 className="kd-library-panel-head">How it looks, with example numbers</h3>;
}

/** What stands under the picture's title: where the draft goes, and that the picture follows its source. */
function metaOf({ of }: TemplateDraft, empty: boolean): string {
  const goes = of ? fileOf(of) : "A draft, not saved yet";
  return empty ? goes : `${goes} · follows the source as you type`;
}

/**
 * The view's foot: what you go on with later, and Save. A new template is named and given a shelf there; a change is let
 * go, or saved in its template's place.
 */
function Foot(props: {
  maker: Maker;
  startFrom: StartSources;
  mac: boolean;
  bench: Bench;
  talk: ReturnType<typeof useTalk>;
  change: Change;
  cwd: string | null;
  saveAs: (as: SaveAs) => Promise<string>;
  saving: boolean;
  onSaving: (open: boolean) => void;
  startOpen: boolean;
  onStartOpen: (open: boolean) => void;
  onPreview: (preview: StartPreview | null) => void;
  onStartPick: (picked: { title: string; dsl: string }) => void;
  onStartError: (why: string) => void;
  onLeave: () => void;
  onSaved: (said: string) => void;
}) {
  const {
    maker,
    startFrom,
    mac,
    bench,
    talk,
    change,
    cwd,
    saveAs,
    saving,
    onSaving,
    startOpen,
    onStartOpen,
    onPreview,
    onStartPick,
    onStartError,
    onLeave,
    onSaved,
  } = props;
  const { draft, surface, data, empty } = bench;
  const kbd = useKeys(mac)("library.save");
  const numbered = talk.open ? maker.keyOf(talk.open.snap.info.id) : undefined;
  const { save, discard } = change;
  return (
    <>
      <ChangeFailed {...{ change, bench, cwd, onSaved }} save={saveAs} />
      <div className="kd-library-actions">
        {draft.of ? (
          <Button variant="quiet" disabled={!discard} onClick={() => discard?.()}>
            Discard the change
          </Button>
        ) : (
          <StartFromButton
            views={maker.views}
            sources={startFrom}
            hasDrawing={!empty}
            open={startOpen}
            onOpenChange={onStartOpen}
            onPreview={onPreview}
            onPick={onStartPick}
            onError={onStartError}
          />
        )}
        <span className="kd-library-actions-gap" />
        <Button variant="quiet" kbd="Esc" onClick={onLeave}>
          Finish later
        </Button>
        {/* A change has no session before you asked for something. */}
        {!(draft.of && talk.begins) && (
          <Button variant="secondary" {...(numbered && { kbd: numbered })} disabled={talk.asking} onClick={talk.show}>
            Show as a session
          </Button>
        )}
        {draft.of ? (
          <Button variant="primary" kbd={kbd} disabled={!save} onClick={() => save?.()}>
            Save
          </Button>
        ) : (
          <NameAndSave
            {...{ cwd, surface, data, onSaved, kbd }}
            save={saveAs}
            open={saving}
            onOpen={onSaving}
            variant="primary"
            align="end"
          />
        )}
      </div>
    </>
  );
}

/** Right half of MakeTemplate: side-by-side comparison, live Start-from preview, or the draft's own picture. */
function RightPane(props: {
  bench: Bench;
  change: Change;
  cwd: string | null;
  saveAs: (as: SaveAs) => Promise<string>;
  onSaved: (said: string) => void;
  preview: StartPreview | null;
  provider?: ProviderId | undefined;
}) {
  const { bench, change, cwd, saveAs, onSaved, preview, provider } = props;
  if (change.theirs !== null) return <CompareVersions {...{ change, bench, cwd, onSaved }} save={saveAs} />;
  if (preview) return <PreviewStart preview={preview} />;
  const { drawn, empty } = bench;
  return (
    <>
      {drawn && !empty && <TryWith drawn={drawn} set={bench.set} onSet={bench.setSet} />}
      <LooksNow bench={bench} />
      <BeforeMistake bench={bench} />
      <Picture bench={bench} provider={provider} />
    </>
  );
}

/** The view on a draft. */
export function MakeTemplate(props: {
  maker: Maker;
  startFrom: StartSources;
  draft: TemplateDraft;
  drew: Drew | undefined;
  mac: boolean;
  divider: ReactNode;
  /** Why the talk didn't begin, from before there was a draft to say it on. */
  failed: string | null;
  onLeave: () => void;
  onSaved: (said: string) => void;
}) {
  const { maker, startFrom, draft, drew, mac, divider, failed, onLeave, onSaved } = props;
  const { of } = draft;
  const chips = useKeys(mac);
  const folder = useFolder(maker, of);
  const bench = useBench(maker.drafts, draft, drew, maker.notice);
  const talk = useTalk(maker, bench, folder, failed);
  const change = useChange(maker.drafts, bench, onSaved, maker.notice);
  const [side, setSide] = useState<(typeof SIDES)[number][0]>(of ? "source" : "steps");
  const [saving, setSaving] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [preview, setPreview] = useState<StartPreview | null>(null);
  const [replaced, setReplaced] = useState<{ title: string; was: string | null } | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const view = useRef<HTMLDivElement>(null);
  const { source, surface, empty, mistakes, isRead } = bench;
  // A template you change is there already, so what you came for is its source, once that is read.
  const begin = useRef(of !== null);
  useEffect(() => {
    if (!begin.current || !isRead) return;
    begin.current = false;
    const its = view.current;
    if (!its?.contains(document.activeElement)) its?.querySelector<HTMLElement>('[role="textbox"]')?.focus();
  }, [isRead]);
  const { words, asking, open } = talk;
  const busy = useBusy(open);
  const provider = open?.snap.info.provider ?? maker.defaultProvider;
  const who = providerName(provider);
  const cwd = draft.folder ?? folder.folder;
  const saveAs = async (as: SaveAs) => {
    await source.flush();
    return maker.drafts.save(draft.id, cwd, as);
  };
  const onStartPick = ({ title, dsl }: { title: string; dsl: string }) => {
    setStartError(null);
    setReplaced({ title, was: empty ? null : source.text });
    source.write(dsl);
  };
  useMakeKeys(view, {
    ask: undefined,
    save: of ? change.save : surface ? () => setSaving(true) : null,
    leave: onLeave,
    focus: talk.focus,
    stop: open && busy ? () => open.client.send({ type: "interrupt" }) : undefined,
  });
  return (
    <Layout
      view={view}
      title={draftTitle(draft)}
      meta={metaOf(draft, empty)}
      divider={divider}
      hints={[
        [["↵"], `send to ${who}`],
        [[chips("library.save")], of ? "save" : "name and save"],
        ...(side === "source" ? [[[modKey(mac, "Z")], "undo"] as const] : []),
        [["Esc"], "finish later"],
      ]}
      left={
        <>
          <header className="kd-make-head">
            <h2 className="kd-library-panel-head">{headOf(draft, change.changed)}</h2>
            <Segments label="Show" value={side} choices={SIDES} onPick={setSide} />
          </header>
          <BenchSide
            {...{ side, bench }}
            strip
            provider={provider}
            startedFrom={replaced?.title ?? null}
            onStartFrom={() => setStartOpen(true)}
            onChange={talk.write}
            onName={() => setSaving(true)}
            onSource={() => setSide("source")}
          />
          <SourceSays bench={bench} provider={provider} />
          {startError && (
            <p className="kd-library-error" role="alert">
              {startError}
            </p>
          )}
          {replaced && replaced.was !== null && (
            <div className="kd-make-folder" role="status">
              <p>Started from “{replaced.title}”.</p>
              <Button
                variant="quiet"
                onClick={() => {
                  if (replaced.was !== null) source.write(replaced.was);
                  setReplaced(null);
                }}
              >
                Put mine back
              </Button>
            </div>
          )}
          <Talk
            {...{ words, asking, mac }}
            maker={open}
            provider={provider}
            folder={cwd}
            asked={draft.asked}
            changes={of !== null}
            focusSignal={talk.focusSignal}
            onWords={talk.setWords}
            offers={mistakes.slice(0, 1).map((one) => fixOf(one, source.text))}
            onAsk={talk.ask}
            begins={talk.begins && !of}
            error={talk.error}
            onSession={talk.show}
          />
          {talk.begins && <WorksIn {...folder} provider={provider} onError={talk.setError} />}
          <Foot
            {...{ maker, startFrom, mac, bench, talk, change, cwd, saveAs, saving, startOpen, onLeave, onSaved }}
            onSaving={setSaving}
            onStartOpen={setStartOpen}
            onPreview={setPreview}
            onStartPick={onStartPick}
            onStartError={setStartError}
          />
        </>
      }
      right={<RightPane {...{ bench, change, cwd, saveAs, onSaved, preview }} provider={provider} />}
    />
  );
}
