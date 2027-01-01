// The Pipelines tab of Work (board PI-runs, plan PA3): the runs of the pipelines in both places by how they stand,
// with the picked one beside them, plus re-run failed, cancel run, and manual pipeline run sheets.

import { isGoing, type PipelineRun, runKey } from "@moonvane/pulls/protocol";
import { type ComponentProps, type RefObject, useEffect, useRef, useState } from "react";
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
import { ConfirmRunActionSheet, type RunAction, RunPipelineSheet } from "./PipelineSheets.js";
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

const mac = typeof navigator !== "undefined" && navigator.userAgent.includes("Macintosh");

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

/** Listens for the `pipelines.run` key on the Pipelines tab while no sheet covers it. */
function useRunPipelineKey(root: RefObject<HTMLElement | null>, active: boolean, onOpen: () => void) {
  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !pressedIn(e, root.current) || !isKey(e, "pipelines.run")) return;
      e.preventDefault();
      openRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root, active]);
}

type RowMenu = NonNullable<ComponentProps<typeof ListRow>["menu"]>;

function rowMenuOf(
  r: PipelineRun,
  deps: {
    openIt: () => void;
    chips: ReturnType<typeof useKeys>;
    onError: (message: string) => void;
    onAction: (action: RunAction) => void;
  },
): RowMenu {
  const { openIt, chips, onError, onAction } = deps;
  const actions = [
    ...(r.state === "failed"
      ? [
          {
            label: "Re-run failed",
            keys: chips("pipelines.rerun"),
            onSelect: () => onAction({ kind: "rerun", run: r }),
          },
        ]
      : []),
    ...(isGoing(r)
      ? [{ label: "Cancel run", keys: chips("pipelines.cancel"), onSelect: () => onAction({ kind: "cancel", run: r }) }]
      : []),
  ];
  return {
    top: { kind: "title", title: r.pipeline, at: branchOf(r) },
    groups: [
      [
        { label: "Open", keys: "↵", onSelect: openIt },
        {
          label: `Open ${onGitHub(r) ? "on" : "in"} ${hostOf(r)}`,
          keys: chips("devops.log"),
          onSelect: () => window.open(r.url, "_blank", "noopener"),
        },
      ],
      ...(actions.length > 0 ? [actions] : []),
      [copyLink(r.url, onError)],
    ],
  };
}

function ActionSheets(props: {
  action: RunAction | null;
  runOpen: boolean;
  bridge: RunProps["bridge"];
  place: Place | null;
  onDone: () => void;
  onCloseAction: () => void;
  onCloseRun: () => void;
}) {
  const { action, runOpen, bridge, place, onDone, onCloseAction, onCloseRun } = props;
  return (
    <>
      {action && (
        <ConfirmRunActionSheet action={action} bridge={bridge} mac={mac} onDone={onDone} onClose={onCloseAction} />
      )}
      {runOpen && <RunPipelineSheet bridge={bridge} place={place} mac={mac} onDone={onDone} onClose={onCloseRun} />}
    </>
  );
}

function NoRuns(props: { place: Place | null; hasAny: boolean; partly: boolean; runKey: string; onRun: () => void }) {
  const { place, hasAny, partly, runKey: kbd, onRun } = props;
  if (place && hasAny) return <Nowhere line={`No pipeline has run in ${place.name} lately.`} />;
  return (
    <EmptyState
      scene="calm"
      line={partly ? "No runs could be read." : "No pipeline has run lately in what you follow."}
    >
      {!partly && (
        <Button variant="secondary" kbd={kbd} onClick={onRun}>
          Run pipeline…
        </Button>
      )}
    </EmptyState>
  );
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
    /** Refreshes runs right after a pipeline action succeeds. */
    onReadNow?: () => void;
  },
) {
  const { runs, partly, place, now, room, at, onAt, onRest, onError, onReadNow, ...run } = props;
  const chips = useKeys();
  const [action, setAction] = useState<RunAction | null>(null);
  const [runOpen, setRunOpen] = useState(false);
  const refresh = () => onReadNow?.();
  const onRerun = (r: PipelineRun) => setAction({ kind: "rerun", run: r });
  const onCancel = (r: PipelineRun) => setAction({ kind: "cancel", run: r });

  const groups = groupRuns(inPlace(runs, place));
  const { passed, folded, shown, shownKey } = standOf(groups, at, now);
  // A run that a newer one took the place of stays on its page.
  const picked = runs.find((r) => runKey(r) === at.picked);
  // Picked from the start, so a later read that puts another row first doesn't change the run beside the list.
  const { open } = at;
  // The one on its page stays there when it is no longer among the last runs.
  const opened = useRef<PipelineRun | null>(null);
  if (picked) opened.current = picked;
  const onPage = open && opened.current && runKey(opened.current) === at.picked ? opened.current : null;
  useEffect(() => {
    if (shownKey !== undefined && !onPage) onAt({ picked: shownKey, open: false });
  }, [shownKey, onPage, onAt]);
  useUnfolded(at.oldShown, onRest);
  useRunPipelineKey(run.root, !onPage && !action && !runOpen, () => setRunOpen(true));

  const sheets = (
    <ActionSheets
      action={action}
      runOpen={runOpen}
      bridge={run.bridge}
      place={place}
      onDone={refresh}
      onCloseAction={() => setAction(null)}
      onCloseRun={() => setRunOpen(false)}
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
        {sheets}
      </>
    );
  if (shownKey === undefined)
    return (
      <>
        <NoRuns
          place={place}
          hasAny={runs.length > 0}
          partly={partly}
          runKey={chips("pipelines.run")}
          onRun={() => setRunOpen(true)}
        />
        {sheets}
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
        cells={[
          r.finished ? lasted(r.started, r.finished, r.waited) : r.started ? ageSince(r.started, now) : null,
          r.finished ? ageSince(r.finished, now) : null,
        ]}
        menu={rowMenuOf(r, { openIt, chips, onError, onAction: setAction })}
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
      <div className="kd-work-sum">
        <h2>
          {lead}
          <HelpMark part="devops.pipelines" />
        </h2>
        <p>{rest}</p>
        <Button variant="secondary" kbd={chips("pipelines.run")} onClick={() => setRunOpen(true)}>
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
      {sheets}
    </div>
  );
}
