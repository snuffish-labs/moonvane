// The Library's Drafts shelf (plan LB11; boards LB-drafts and LB-drafts-pictures): the templates you are still making,
// with how far each has come.

import { type JsonObject, parseAndValidateSurface, printedData } from "@moonvane/dsl";
import { BookmarkPlus, TriangleAlert } from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import type { TemplateDraft } from "../../shared/templates.js";
import { Button } from "../../ui/components/Button.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import type { Report } from "../../ui/components/ReportButton.js";
import { type Chips, useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { markedRuns } from "../find/marked-runs.js";
import { modKey } from "../keys.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { NameAndSave } from "../surface/SaveTemplateButton.js";
import { Drawn } from "./Drawn.js";
import { NothingDrawn } from "./make/bench.js";
import { discardChange, saveChange } from "./make/change.js";
import type { Maker } from "./make/MakeView.js";
import { Card, CardShelf, CardShelves } from "./Pictures.js";
import { changedAgo, changedCell, type Drew, draftSays, draftTitle } from "./read-drafts.js";
import { fileOf, macrosOf, problemText } from "./shelves.js";

/** What can be done to a draft, from its panel, its menu and the keys. */
export type DraftActs = {
  asView: () => void;
  /** Null for a change to a template in which nothing was asked: its talk begins with that. */
  asSession: (() => void) | null;
  /** Opens Name and save, or saves a change in its template's place; null while nothing in it can be saved. */
  save: (() => void) | null;
  remove: () => void;
};

/** What saving a draft, and being rid of it, are called: for a change to a template, and for a new one. */
const wordsFor = ({ of }: TemplateDraft) =>
  of ? { save: "Save", remove: "Discard the change" } : { save: "Name and save", remove: "Delete" };

const menuOf = (
  draft: TemplateDraft,
  act: DraftActs,
  chips: Chips,
  mac: boolean,
): readonly (readonly MenuAction[])[] => [
  [
    { label: "Open as a view", keys: "↵", onSelect: act.asView },
    ...(act.asSession ? [{ label: "Open as a session", keys: modKey(mac, "↵"), onSelect: act.asSession }] : []),
  ],
  [
    {
      label: wordsFor(draft).save,
      keys: chips("library.save"),
      disabled: act.save === null,
      onSelect: () => act.save?.(),
    },
  ],
  [{ label: wordsFor(draft).remove, keys: chips("library.delete"), destructive: true, onSelect: act.remove }],
];

/** Their names aren't written over them: each says what it is. */
const COLUMNS: readonly Column[] = [
  { name: "How far it is", width: "minmax(0, 200px)", ultra: "minmax(0, 320px)", quiet: true },
  { name: "Last changed", width: "48px", numeric: true, quiet: true },
];

/** The picture on a draft's card, or words that say why there is none. */
function pictureOf({ drawn, problem, macros }: TemplateDraft, drew: Drew | undefined): ReactNode {
  if (problem) return <span className="kd-library-picture-none">Has a mistake</span>;
  if (!drawn) return <span className="kd-make-nothing">Nothing drawn yet</span>;
  return drew && "dsl" in drew && <Drawn source={drew.dsl} macros={macrosOf(macros)} />;
}

/** Your drafts, as a list or as pictures. */
export function DraftShelf(props: {
  drafts: readonly TemplateDraft[];
  mode: "list" | "pictures";
  shown: TemplateDraft | undefined;
  query: string;
  now: number;
  mac: boolean;
  drawn: ReadonlyMap<string, Drew>;
  onPick: (draft: TemplateDraft) => void;
  actsOf: (draft: TemplateDraft) => DraftActs;
}) {
  const { drafts, mode, shown, query, now, mac, drawn, onPick, actsOf } = props;
  const chips = useKeys(mac);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (mode === "pictures")
    return (
      <CardShelves>
        <CardShelf title="Drafts" count={drafts.length}>
          {drafts.map((draft) => {
            const act = actsOf(draft);
            return (
              <Card
                key={draft.id}
                name={draftTitle(draft)}
                words={draftSays(draft)}
                age={changedAgo(draft, now)}
                picture={pictureOf(draft, drawn.get(draft.id))}
                picked={draft.id === shown?.id}
                onPick={() => onPick(draft)}
                onOpen={act.asView}
                menu={menuOf(draft, act, chips, mac)}
              />
            );
          })}
        </CardShelf>
      </CardShelves>
    );
  return (
    <GroupedList columns={COLUMNS}>
      <ListGroup title="Drafts" count={drafts.length}>
        {drafts.map((draft) => {
          const [act, title] = [actsOf(draft), draftTitle(draft)];
          return (
            <ListRow
              key={draft.id}
              icon={draft.problem ? <TriangleAlert className="kd-library-broken" /> : <BookmarkPlus />}
              title={title}
              marked={
                words.length > 0 &&
                markedRuns(title, words).map((r) => (r.on ? <mark key={r.at}>{r.text}</mark> : r.text))
              }
              number=""
              picked={draft.id === shown?.id}
              onFocus={() => onPick(draft)}
              onPick={() => onPick(draft)}
              onOpen={act.asView}
              columns={COLUMNS}
              cells={[draftSays(draft), changedCell(draft, now)]}
              menu={{ top: { kind: "none", label: title }, groups: menuOf(draft, act, chips, mac) }}
            />
          );
        })}
      </ListGroup>
    </GroupedList>
  );
}

/** What Name and save takes of a draft's source: its surface and the example data in it; null for one with a mistake. */
function toSave(draft: TemplateDraft, drew: Drew | undefined) {
  const dsl = drew && "dsl" in drew && !draft.problem ? drew.dsl : "";
  // A change to a template isn't saved with a name, so no macros of a kit are in it.
  const { surface } = parseAndValidateSurface(dsl);
  let data: JsonObject = {};
  try {
    data = printedData(dsl);
  } catch {
    // The picture says that its example data can't be read.
  }
  return { surface: dsl === "" ? null : surface, data };
}

/** The picked draft whole, with what you can do with it. */
export function DraftPanel(props: {
  draft: TemplateDraft;
  drew: Drew | undefined;
  now: number;
  mac: boolean;
  maker: Maker;
  acts: ReturnType<typeof useDraftActs>;
}) {
  const { draft, drew, now, mac, maker, acts } = props;
  const { saving, setSaving, onSaved } = acts;
  const act = acts.actsOf(draft);
  const chips = useKeys(mac);
  const { surface, data } = useMemo(() => toSave(draft, drew), [draft, drew]);
  const cwd = draft.folder ?? maker.folder;
  return (
    <aside className="kd-library-panel" aria-label="Draft">
      <h2 className="kd-library-panel-title">{draftTitle(draft)}</h2>
      <p className="kd-library-panel-meta">
        {draft.of
          ? `A change to ${fileOf(draft.of)} · ${changedAgo(draft, now)}`
          : `A draft · ${changedAgo(draft, now)} · no shelf yet`}
      </p>
      <div className="kd-library-acts">
        <div className="kd-library-actions">
          <Button variant="primary" kbd="↵" onClick={act.asView}>
            Open as a view
          </Button>
          {act.asSession && (
            <Button variant="secondary" kbd={modKey(mac, "↵")} onClick={act.asSession}>
              Open as a session
            </Button>
          )}
        </div>
        <div className="kd-library-actions">
          {draft.of ? (
            <Button variant="quiet" kbd={chips("library.save")} disabled={!act.save} onClick={() => act.save?.()}>
              {wordsFor(draft).save}
            </Button>
          ) : (
            <NameAndSave
              {...{ cwd, surface, data, onSaved }}
              save={(as) => maker.drafts.save(draft.id, cwd, as)}
              open={saving === draft.id}
              onOpen={(open) => setSaving(open ? draft.id : null)}
              variant="quiet"
              align="start"
              kbd={chips("library.save")}
            />
          )}
          <span className="kd-library-actions-gap" />
          <Button variant="quiet" kbd={chips("library.delete")} onClick={act.remove}>
            {wordsFor(draft).remove}
          </Button>
        </div>
      </div>
      {draft.problem && (
        <p className="kd-library-error" role="alert">
          This draft can't be saved until its mistake is right. {problemText(draft.problem)}
        </p>
      )}
      {!draft.drawn && draft.asked !== "" && (
        <>
          <h3 className="kd-library-panel-head">What you asked for</h3>
          <p className="kd-library-panel-text">{draft.asked}</p>
        </>
      )}
      {draft.drawn ? (
        <SoFar draft={draft} drew={drew} />
      ) : (
        !draft.problem && <NothingDrawn title="Nothing is drawn yet" provider={maker.defaultProvider} />
      )}
    </aside>
  );
}

/** How a draft looks by now, under what its data is called. */
function SoFar({ draft, drew }: { draft: TemplateDraft; drew: Drew | undefined }) {
  if (drew === undefined) return <p className="kd-library-note">Reading the draft…</p>;
  if ("error" in drew)
    return (
      <p className="kd-library-error" role="alert">
        {drew.error}
      </p>
    );
  if (draft.problem) return null;
  return (
    <>
      <h3 className="kd-library-panel-head">How it looks so far{drew.shown && `, with “${drew.shown}”`}</h3>
      <Drawn source={drew.dsl} macros={macrosOf(draft.macros)} />
    </>
  );
}

/** What can be done to your drafts. `said` is what one of them did, or why it couldn't. */
export function useDraftActs(given: {
  maker: Maker;
  onView: (draft: TemplateDraft) => void;
  onPick: (draft: TemplateDraft) => void;
  onDone: () => void;
}) {
  const { maker, onView, onPick, onDone } = given;
  const [said, setSaid] = useState<Report | null>(null);
  /** The draft whose Name and save is open. */
  const [saving, setSaving] = useState<string | null>(null);
  const busy = useRef(false);
  const run = (what: string, make: () => Promise<string | null>) => {
    // One at a time: a key pressed twice would ask again for a draft that is on its way out.
    if (busy.current) return;
    busy.current = true;
    setSaid(null);
    make()
      .then((text) => {
        if (text === null) return;
        setSaid({ text, failed: false });
        onDone();
      })
      .catch((err: unknown) => setSaid({ text: `Couldn't ${what}: ${errorText(err)}`, failed: true }))
      .finally(() => {
        busy.current = false;
      });
  };
  const asSession = (draft: TemplateDraft) => () =>
    run("open the draft as a session", async () => {
      const cwd = draft.folder ?? maker.folder ?? (await maker.pickFolder());
      if (cwd !== null) maker.onSession(await maker.drafts.talk(draft.id, cwd));
      return null;
    });
  /** A change goes in its template's place, which needs no name; where that can't be, the view has what else can. */
  const save = (draft: TemplateDraft) => {
    if (draft.of)
      return run("save the change", () =>
        saveChange(maker.drafts, draft).catch((err: unknown) => {
          throw new Error(`${errorText(err)} Open the change to save it as a new template.`);
        }),
      );
    onPick(draft);
    setSaving(draft.id);
  };
  const actsOf = (draft: TemplateDraft): DraftActs => ({
    asView: () => onView(draft),
    asSession: draft.of && draft.folder === null ? null : asSession(draft),
    save: draft.drawn && !draft.problem ? () => save(draft) : null,
    remove: () =>
      draft.of
        ? run("discard the change", () => discardChange(maker.drafts, draft))
        : run("delete the draft", async () => {
            await maker.drafts.remove(draft.id);
            return `Moved “${draftTitle(draft)}” to the trash. Put it back from there to have it again.`;
          }),
  });
  const onSaved = (text: string) => {
    setSaid({ text, failed: false });
    onDone();
  };
  return { said, saving, setSaving, actsOf, onSaved };
}
