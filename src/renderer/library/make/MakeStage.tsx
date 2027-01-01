// A template's draft on the stage of the session that makes it (plan LB11, board LB-make-session): the same draft and the
// same talk as in the Library's view, with the talk large and the bench on the stage.

import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import { BookmarkPlus } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { TemplateDraftsBridge } from "../../../shared/ipc.js";
import type { TemplateDraft } from "../../../shared/templates.js";
import { Button } from "../../../ui/components/Button.js";
import { layerOpen } from "../../../ui/sheet-open.js";
import { isKey, useKeys } from "../../bound-keys.js";
import { errorText } from "../../error-text.js";
import type { MakingSlot } from "../../session/SessionView.js";
import { NameAndSave } from "../../surface/SaveTemplateButton.js";
import { type Drew, draftTitle, isBlank, useDrafts, useDrawn } from "../read-drafts.js";
import { BeforeMistake, type Bench, BenchSide, fixOf, Picture, type Side, SourceSays, useBench } from "./bench.js";
import { StepStrip } from "./Steps.js";
import { Segments, TryWith, triedWith } from "./TryWith.js";
import { asksWords } from "./words.js";
import "../library.css";
import "./make.css";

const SIDES = [
  ["picture", "Picture"],
  ["steps", "Steps"],
  ["source", "Source"],
  ["asks", "Asks for"],
] as const;

const STEPS = ["Describe", "Draft", "Try it", "Name and save"];

/** What a blank draft was started over from, by the blank one's id: kept while the window is open. */
const overFrom = new Map<string, Pick<TemplateDraft, "id" | "title" | "asked">>();

/** What the draft's session asks of the window. */
export type StageActs = {
  /** The folder the session works in. */
  cwd: string;
  /** What the session is called, which its draft doesn't decide. */
  title: string | undefined;
  onRename: (title: string) => Promise<void>;
  /** Shows a session. */
  onSession: (id: string) => void;
  /** Shows the draft in the Library's view. */
  onView: () => void;
  /** Shows a draft on the Library's Drafts shelf. */
  onDrafts: (id: string) => void;
  /** Says what happened outside the stage, which changes as the draft is saved. */
  notice: (text: string) => void;
};

/** Makes a new draft with a talk of its own; the one it is pressed on stays in Drafts as it is. */
function useStartOver(drafts: TemplateDraftsBridge, draft: TemplateDraft, acts: StageActs) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    const id = await drafts.start("");
    overFrom.set(id, draft);
    const session = await drafts.talk(id, acts.cwd);
    // The two would have the same name in the sidebar; one you named yourself keeps that.
    if (acts.title === "New template") await acts.onRename(`New template · ${draftTitle(draft)}`);
    acts.onSession(session);
  };
  return {
    busy,
    error,
    press: () => {
      setBusy(true);
      setError(null);
      start()
        .catch((err: unknown) => setError(`Couldn't start over: ${errorText(err)}`))
        .finally(() => setBusy(false));
    },
  };
}

/** Name and save's key, from anywhere in the session while it is the one you look at. */
function useSaveKey(visible: boolean, save: () => void) {
  const press = useEffectEvent(save);
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !isKey(e, "library.save") || layerOpen()) return;
      e.preventDefault();
      press();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);
}

/** What stands under the draft on the stage, whichever of its sides shows. */
function Foot(props: {
  drafts: TemplateDraftsBridge;
  bench: Bench;
  side: Side;
  acts: StageActs;
  mac: boolean;
  visible: boolean;
  onAsk: ((message: string) => void) | undefined;
  saving: boolean;
  onSaving: (open: boolean) => void;
}) {
  const { drafts, bench, side, acts, mac, visible, onAsk, saving, onSaving } = props;
  const { draft, drawn, source, surface, data, empty, mistakes, set, setSet } = bench;
  const chips = useKeys(mac);
  const over = useStartOver(drafts, draft, acts);
  const blank = isBlank(draft);
  const from = blank ? overFrom.get(draft.id) : undefined;
  const [mistake] = mistakes;
  const fix = mistake && onAsk ? fixOf(mistake, source.text) : null;
  useSaveKey(visible, () => surface && onSaving(true));
  return (
    <div className="kd-make-foot">
      {side === "picture" && drawn && !empty && <TryWith drawn={drawn} set={set} onSet={setSet} />}
      {!empty && side !== "asks" && (
        <p className="kd-library-note">Asks for: {asksWords(data) ?? "nothing, so it shows the same each time"}.</p>
      )}
      <SourceSays bench={bench} />
      {over.error && (
        <p className="kd-library-error" role="alert">
          {over.error}
        </p>
      )}
      <div className="kd-library-actions">
        <NameAndSave
          {...{ cwd: acts.cwd, surface, data }}
          save={async (as) => {
            await source.flush();
            return drafts.save(draft.id, acts.cwd, as);
          }}
          onSaved={acts.notice}
          open={saving}
          onOpen={onSaving}
          variant="primary"
          align="start"
          kbd={chips("library.save")}
        />
        {fix && (
          <Button variant="secondary" onClick={() => onAsk?.(fix.message)}>
            {fix.label}
          </Button>
        )}
        <Button variant="quiet" disabled={blank || over.busy} onClick={over.press}>
          Start over
        </Button>
        <span className="kd-library-actions-gap" />
        <Button variant="secondary" kbd={chips("window.library")} onClick={acts.onView}>
          Show as a view
        </Button>
      </div>
      <div className="kd-make-kept">
        <BookmarkPlus className="kd-surf-icon" aria-hidden="true" />
        <p className="kd-library-note">
          {from
            ? `${draftTitle(from)} is in the Library's Drafts, as it was.`
            : "Kept in the Library's Drafts as you go, so you can finish it later."}
        </p>
        {(from || !blank) && (
          <Button variant="quiet" onClick={() => acts.onDrafts((from ?? draft).id)}>
            Show in Drafts
          </Button>
        )}
      </div>
    </div>
  );
}

/** The id of the surface a source draws; null for one that draws none. */
function surfaceOf(source: string | null): string | null {
  const { surface } = parseAndValidateSurface(source ?? "");
  return surface ? extractSurfaceSummary(surface).id : null;
}

function DraftStage(props: {
  drafts: TemplateDraftsBridge;
  draft: TemplateDraft;
  drew: Drew;
  its: MakingSlot;
  acts: StageActs;
  mac: boolean;
}) {
  const { drafts, draft, drew, its, acts, mac } = props;
  const bench = useBench(drafts, draft, drew, acts.notice, its.visible);
  const [side, setSide] = useState<Side>("picture");
  const [saving, setSaving] = useState(false);
  // Shown over the other surfaces once you pick its tab, while it has no surface of its own there.
  const [picked, setPicked] = useState(false);
  const { drawn, empty, good, set } = bench;
  const surface = useMemo(() => surfaceOf(good), [good]);
  const on = surface !== null && its.surfaces.has(surface);
  const tab = { name: "New template", icon: <BookmarkPlus className="kd-surf-icon" aria-hidden="true" /> };
  const strip = <StepStrip steps={STEPS} at={saving ? 3 : empty ? (isBlank(draft) ? 0 : 1) : 2} />;
  const show = (
    <>
      <div className="kd-make-try">
        <span className="kd-library-panel-head">Show</span>
        <Segments label="Show" value={side} choices={SIDES} onPick={setSide} />
      </div>
      {side === "picture" && <BeforeMistake bench={bench} />}
    </>
  );
  const instead =
    side === "picture" ? null : (
      <BenchSide {...{ side, bench }} strip={false} onChange={its.write} onName={() => setSaving(true)} />
    );
  const foot = (
    <Foot
      {...{ drafts, bench, side, acts, mac, saving }}
      visible={its.visible}
      onAsk={its.live ? its.send : undefined}
      onSaving={setSaving}
    />
  );
  const meta = "A draft, not saved yet";
  if (on)
    return its.stage({
      draft: {
        ...{ surface, tab, strip, meta, show, instead, after: foot },
        data: drawn ? triedWith(drawn, set) : undefined,
      },
    });
  return its.stage({
    view: {
      ...{ id: "the draft", help: "chat.surface", ...tab },
      front: !its.covered && (picked || !its.holds),
      onShow: () => setPicked(true),
      onOther: () => setPicked(false),
      draw: () => (
        <div className="kd-make-blank">
          {strip}
          <h2 className="kd-library-panel-title">{empty ? "New template" : draftTitle(draft)}</h2>
          <p className="kd-library-note">{meta}</p>
          {show}
          {instead ?? <Picture bench={bench} />}
          {foot}
        </div>
      ),
    },
  });
}

/** The stage of the session that makes the draft `id`: a stage like any other once there is no such draft. */
export function MakeStage(props: {
  id: string;
  drafts: TemplateDraftsBridge;
  its: MakingSlot;
  acts: StageActs;
  mac: boolean;
}) {
  const { id, drafts, its, acts, mac } = props;
  const { drafts: all, error } = useDrafts(drafts);
  const draft = all?.find((d) => d.id === id);
  const drew = useDrawn(drafts, draft ? [draft] : []).get(id);
  // Until it is read, which surface on the stage is the draft isn't known.
  if (draft) return drew ? <DraftStage {...{ drafts, draft, drew, its, acts, mac }} /> : null;
  return (
    <>
      {error && (
        <p className="kd-library-error" role="alert">
          {error}
        </p>
      )}
      {(all || error) && its.stage({})}
    </>
  );
}
