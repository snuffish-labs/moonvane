// The Pipelines tab of Work (board PI-runs, plan PA3): the runs of the pipelines in both places by how they stand, with
// the picked one beside them, run actions in the panel, and Run pipeline beside the list head (Direction A).

import { isGoing, type PipelineRun, runKey } from "@moonvane/pulls/protocol";
import { useEffect, useRef, useState } from "react";
import type { Place } from "../../../shared/place.js";
import { Button } from "../../../ui/components/Button.js";
import { EmptyState } from "../../../ui/components/EmptyState.js";
import { isKey, useKeys } from "../../bound-keys.js";
import { Folded } from "../../find/unfold.js";
import { HelpMark } from "../../help/HelpMark.js";
import { type Column, GroupedList, ListFold, ListFolds, ListGroup, ListRow } from "../../list/ListGroup.js";
import { Nowhere } from "../../places/Nowhere.js";
import { hostOf, inPlace, onGitHub } from "../host.js";
import { BesideList } from "../ItemPanel.js";
import { pressedIn } from "../ours.js";
import type { RunsAt } from "../place.js";
import { copyLink } from "../row-menu.js";
import { ageSince } from "../when.js";
import {
  apartBy,
  branchOf,
  groupRuns,
  lasted,
  OLD_DAYS,
  partOld,
  type RunGroups,
  runsHeadline,
  someOf,
} from "./groups.js";
import { CancelRunSheet, RerunSheet, TriggerPipelineSheet } from "./PipelineSheets.js";
import { RunRing } from "./RunRing.js";
import { RunPage, RunPanel, type RunProps } from "./RunSays.js";
import "../item-panel.css";
import "./pipelines.css";

const COLUMNS: readonly Column[] = [
  { name: "Took", width: "64px", narrow: "56px", numeric: true },
  { name: "Ended", width: "48px", narrow: "40px", numeric: true },
];

/** The picked key while the line that what passed long ago is folded to has the focus. */
const OLD = "old";

type ActionSheet = { kind: "rerun"; run: PipelineRun } | { kind: "cancel"; run: PipelineRun } | { kind: "trigger" };

/** What a run's second line says after its pipeline: where it ran, for whom, and how far it came or where it failed. */
function Note({ run }: { run: PipelineRun }) {
  const who = run.scheduled ? "on a schedule" : run.by;
  const { jobs } = run;
  const rest =
    run.state === "queued"
      ? ["waits to start"]
      : run.state === "running"
        ? [who, jobs && `${jobs.done} of ${jobs.of} jobs done`]
        : [who, run.failedIn];
  return (
    <>
      {run.state === "failed" && run.onDefault ? <span className="kd-work-bad">{branchOf(run)}</span> : branchOf(run)}
      {rest.filter(Boolean).map((words) => ` · ${words}`)}
    </>
  );
}

/** What of `groups` shows while what passed long ago is folded or not, and the row that is picked; none when all are empty. */
function standOf(groups: RunGroups, at: RunsAt, now: number) {
  const { recent, old } = at.oldShown ? { recent: groups.passed, old: [] } : partOld(groups.passed, now);
  const rows = [...groups.going, ...groups.failed, ...recent];
  const onFold = old.length > 0 && (at.picked === OLD || rows.length === 0);
  const shown = onFold ? undefined : (rows.find((r) => runKey(r) === at.picked) ?? rows[0]);
  return { passed: recent, folded: old, shown, shownKey: onFold ? OLD : shown && runKey(shown) };
}

/** Unfolding takes away the button that had focus: the first run it showed gets it. */
function useUnfolded(oldShown: boolean, onRest: () => void) {
  const was = useRef(oldShown);
  useEffect(() => {
    // ⌘F opens it too, and goes on.
    if (oldShown && !was.current && !document.activeElement?.closest(".kd-find")) onRest();
    was.current = oldShown;
  }, [oldShown, onRest]);
}

function ActionSheetDialog(props: {
  sheet: ActionSheet | null;
  bridge: RunProps["bridge"];
  place: Place | null;
  onDone: () => void;
  onClose: () => void;
}) {
  const { sheet, bridge, place, onDone, onClose } = props;
  if (sheet?.kind === "rerun") return <RerunSheet run={sheet.run} bridge={bridge} onDone={onDone} onClose={onClose} />;
  if (sheet?.kind === "cancel")
    return <CancelRunSheet run={sheet.run} bridge={bridge} onDone={onDone} onClose={onClose} />;
  if (sheet?.kind === "trigger")
    return <TriggerPipelineSheet bridge={bridge} place={place} onDone={onDone} onClose={onClose} />;
  return null;
}

function rowDuration(r: PipelineRun, now: number): string | null {
  if (r.finished) return lasted(r.started, r.finished, r.waited);
  return r.started ? ageSince(r.started, now) : null;
}

function rowActionItems(
  r: PipelineRun,
  chips: ReturnType<typeof useKeys>,
  onRerun: (run: PipelineRun) => void,
  onCancel: (run: PipelineRun) => void,
) {
  if (r.state === "failed") return [{ label: "Re-run…", keys: chips("pipelines.rerun"), onSelect: () => onRerun(r) }];
  if (isGoing(r)) return [{ label: "Cancel run…", keys: chips("pipelines.cancel"), onSelect: () => onCancel(r) }];
  return [];
}

function useTriggerKey(root: RunProps["root"], onTrigger: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !pressedIn(e, root.current) || !isKey(e, "pipelines.run")) return;
      e.preventDefault();
      onTrigger();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root, onTrigger]);
}

export function Pipelines(
  props: Omit<RunProps, "run" | "onRerun" | "onCancel"> & {
    runs: readonly PipelineRun[];
    /** Whether the read left something out. */
    partly: boolean;
    /** The place whose runs alone show, null for all of them. */
    place: Place | null;
    now: number;
    /** Whether the list has room for the panel beside it. */
    room: boolean;
    at: RunsAt;
    onAt: (change: Partial<RunsAt>) => void;
    /** Gives the focus back to the picked row. */
    onRest: () => void;
    onError: (message: string) => void;
    /** Reads runs again after a user-confirmed pipeline action. */
    onReadNow?: () => void;
  },
) {
  const { runs, partly, place, now, room, at, onAt, onRest, onError, onReadNow, ...run } = props;
  const chips = useKeys();
  const [sheet, setSheet] = useState<ActionSheet | null>(null);
  const groups = groupRuns(inPlace(runs, place));
  const { passed, folded, shown, shownKey } = standOf(groups, at, now);
  const picked = runs.find((r) => runKey(r) === at.picked);
  const { open } = at;
  const opened = useRef<PipelineRun | null>(null);
  if (picked) opened.current = picked;
  const onPage = open && opened.current && runKey(opened.current) === at.picked ? opened.current : null;
  useEffect(() => {
    if (shownKey !== undefined && !onPage) onAt({ picked: shownKey, open: false });
  }, [shownKey, onPage, onAt]);
  useUnfolded(at.oldShown, onRest);
  useTriggerKey(run.root, () => setSheet({ kind: "trigger" }));

  const onRerun = (target: PipelineRun) => setSheet({ kind: "rerun", run: target });
  const onCancel = (target: PipelineRun) => setSheet({ kind: "cancel", run: target });
  const sheetNode = (
    <ActionSheetDialog
      sheet={sheet}
      bridge={run.bridge}
      place={place}
      onDone={() => onReadNow?.()}
      onClose={() => setSheet(null)}
    />
  );

  if (onPage)
    return (
      <>
        <RunPage
          key={runKey(onPage)}
          {...run}
          run={onPage}
          onRerun={onRerun}
          onCancel={onCancel}
          onBack={() => onAt({ open: false })}
        />
        {sheetNode}
      </>
    );
  if (shownKey === undefined)
    return (
      <>
        {place && runs.length > 0 ? (
          <Nowhere line={`No pipeline has run in ${place.name} lately.`} />
        ) : (
          <EmptyState
            scene="calm"
            line={partly ? "No runs could be read." : "No pipeline has run lately in what you follow."}
          />
        )}
        {sheetNode}
      </>
    );
  const { lead, rest } = runsHeadline(groups);
  const row = (r: PipelineRun) => {
    const key = runKey(r);
    const pick = () => onAt({ picked: key });
    const openIt = () => onAt({ picked: key, open: true });
    return (
      <ListRow
        key={key}
        icon={<RunRing state={r.state} jobs={r.jobs} />}
        title={r.title}
        number={apartBy(r)}
        under={{ place: place && onGitHub(r) ? null : r.repository, note: <Note run={r} /> }}
        picked={key === shownKey}
        onFocus={pick}
        onPick={room ? pick : undefined}
        onOpen={openIt}
        columns={COLUMNS}
        cells={[rowDuration(r, now), r.finished ? ageSince(r.finished, now) : null]}
        menu={{
          top: { kind: "title", title: r.pipeline, at: branchOf(r) },
          groups: [
            [
              { label: "Open", keys: "↵", onSelect: openIt },
              ...rowActionItems(r, chips, onRerun, onCancel),
              {
                label: `Open ${onGitHub(r) ? "on" : "in"} ${hostOf(r)}`,
                keys: chips("devops.log"),
                onSelect: () => window.open(r.url, "_blank", "noopener"),
              },
            ],
            [copyLink(r.url, onError)],
          ],
        }}
      />
    );
  };
  const unfold = () => onAt({ picked: folded[0] ? runKey(folded[0]) : null, oldShown: true });
  const fold = folded.length > 0 && (
    <ListFold
      title={`${folded.length} passed over ${OLD_DAYS} days ago`}
      note={someOf(folded.map((r) => (place && onGitHub(r) ? r.pipeline : r.repository)))}
      picked={shownKey === OLD}
      onFocus={() => onAt({ picked: OLD })}
      onOpen={unfold}
    />
  );
  const groupsShown = [
    ["Running now", groups.going],
    ["Failed last", groups.failed],
    ["Passed last", passed],
  ] as const;
  return (
    <div className="kd-work-page kd-work-mine">
      <div className="kd-work-sum kd-pipelines-head">
        <div>
          <h2>
            {lead}
            <HelpMark part="devops.pipelines" />
          </h2>
          <p>{rest}</p>
        </div>
        <Button variant="secondary" kbd={chips("pipelines.run")} onClick={() => setSheet({ kind: "trigger" })}>
          Run pipeline…
        </Button>
      </div>
      <GroupedList columns={COLUMNS} roomy={!room}>
        {groupsShown.map(
          ([title, its]) =>
            its.length > 0 && (
              <ListGroup key={title} title={title} count={its.length}>
                {its.map(row)}
                {its === passed && fold}
              </ListGroup>
            ),
        )}
        {passed.length === 0 && fold && <ListFolds>{fold}</ListFolds>}
        <Folded open={false} onUnfold={unfold}>
          {() => folded.map(row)}
        </Folded>
      </GroupedList>
      {room && shown && (
        <RunPanel
          {...run}
          run={shown}
          onRerun={onRerun}
          onCancel={onCancel}
          onRest={onRest}
          onOpen={() => onAt({ picked: runKey(shown), open: true })}
        />
      )}
      {/* Its room stays, so the rows don't move under the pointer as the pick goes to a run and back. */}
      {room && !shown && (
        <BesideList>
          <div className="kd-item-panel">
            <p className="kd-item-note">What passed long ago shows when you open this line.</p>
          </div>
        </BesideList>
      )}
      {sheetNode}
    </div>
  );
}
