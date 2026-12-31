// The short list under the title bar (board PI-short): what runs now and what failed last, with the step that broke. It
// has no log: a run opens in Work's Pipelines tab.

import { type PipelineRun, runKey } from "@moonvane/pulls/protocol";
import { PopoverTitle } from "@ui-sdk/react/popover";
import { useEffect, useRef } from "react";
import type { Place } from "../../../shared/place.js";
import { Button } from "../../../ui/components/Button.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { ContextMenu } from "../../../ui/components/Menu.js";
import { isKey, useKeys } from "../../bound-keys.js";
import { hostOf, onGitHub } from "../host.js";
import { copyLink } from "../row-menu.js";
import { ageSince, agoSince } from "../when.js";
import { apartBy, branchOf, type RunGroups, standsIn } from "./groups.js";
import { RunRing, STATE_WORDS } from "./RunRing.js";
import "./runs-list.css";

/** When it ended, how long it has run, or that it waits. */
function when(run: PipelineRun, now: number): string {
  if (run.finished) return agoSince(run.finished, now);
  return run.started ? ageSince(run.started, now) : STATE_WORDS[run.state];
}

function Row(props: {
  run: PipelineRun;
  now: number;
  onFocus: () => void;
  onShow: () => void;
  onError: (message: string) => void;
}) {
  const { run, now, onFocus, onShow, onError } = props;
  const { jobs } = run;
  const far = run.state === "running" ? jobs && `${jobs.done} of ${jobs.of} jobs done` : null;
  const who = run.scheduled ? "on a schedule" : run.by;
  const rest = [`${apartBy(run)} on ${branchOf(run)}`, run.state === "failed" ? who : far].filter(Boolean);
  return (
    <ContextMenu
      render={<li />}
      top={{ kind: "title", title: run.pipeline, at: branchOf(run) }}
      groups={[
        [
          { label: "Open", keys: "↵", onSelect: onShow },
          {
            label: `Open ${onGitHub(run) ? "on" : "in"} ${hostOf(run)}`,
            onSelect: () => window.open(run.url, "_blank", "noopener"),
          },
        ],
        [copyLink(run.url, onError)],
      ]}
    >
      <button type="button" className="kd-runs-row" data-run={runKey(run)} onFocus={onFocus} onClick={onShow}>
        <span className="kd-runs-mark">
          <RunRing state={run.state} jobs={jobs} />
        </span>
        <span className="kd-runs-says">
          <b>{run.title}</b>
          <span className="kd-runs-note">
            <b>{run.repository}</b> · {rest.join(" · ")}
          </span>
          {run.failedIn && (
            <span className="kd-runs-why">
              <span aria-hidden="true">✗ </span>
              <span className="kd-sr-only">Failed in </span>
              {run.failedIn}
            </span>
          )}
        </span>
        <span className="kd-runs-note">{when(run, now)}</span>
        <Kbd keys="↵" />
      </button>
    </ContextMenu>
  );
}

export function RunsList(props: {
  groups: RunGroups;
  place: Place | null;
  now: number;
  mac: boolean;
  /** Whether the read left something out, or is an old one. */
  partly: boolean;
  onShow: (run: string | null) => void;
  onClose: () => void;
  /** Says what a run's menu couldn't do. */
  onError: (message: string) => void;
}) {
  const { groups, place, now, mac, partly, onShow, onClose, onError } = props;
  const chips = useKeys(mac);
  const { going, failed, passed } = groups;
  const says = standsIn(groups, partly);
  const box = useRef<HTMLDivElement>(null);
  /** The row that had the focus last. */
  const at = useRef<string | null>(null);
  // It takes the focus itself, since the first time it comes after the popover has opened, and a run that ends leaves its
  // list, and the focus with it.
  useEffect(() => {
    if (box.current?.contains(document.activeElement)) return;
    const rows = [...(box.current?.querySelectorAll<HTMLElement>(".kd-runs-row") ?? [])];
    (rows.find((r) => r.dataset.run === at.current) ?? rows[0] ?? box.current)?.focus();
  });
  const lists = [
    { name: "Running", runs: going },
    { name: "Failed last", runs: failed },
  ];
  const sum = [says.failed, says.running, says.waits, says.passed].filter(Boolean).join(", ");
  const more = going.length + failed.length > 0 ? " more" : "";
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the popover's own key, for the button at its foot.
    <div
      ref={box}
      className="kd-runs-page"
      tabIndex={-1}
      data-nav-list=".kd-runs-row"
      onKeyDown={(e) => {
        if (!isKey(e.nativeEvent, "pipelines.all", mac)) return;
        e.preventDefault();
        e.stopPropagation();
        onShow(null);
      }}
    >
      <div className="kd-runs-head">
        <PopoverTitle className="kd-runs-title">Pipelines</PopoverTitle>
        <span className="kd-runs-note">{place ? `${sum} in ${place.name}`.trim() : sum}</span>
        <Button variant="quiet" kbd="Esc" onClick={onClose}>
          Close
        </Button>
      </div>
      <div className="kd-runs-lists">
        {lists.map(
          ({ name, runs }) =>
            runs.length > 0 && (
              <section key={name} aria-label={name}>
                <h3>{`${name}, ${runs.length}`}</h3>
                <ul>
                  {runs.map((run) => (
                    <Row
                      key={runKey(run)}
                      {...{ run, now, onError }}
                      onFocus={() => {
                        at.current = runKey(run);
                      }}
                      onShow={() => onShow(runKey(run))}
                    />
                  ))}
                </ul>
              </section>
            ),
        )}
        {going.length + failed.length === 0 && !partly && (
          <p className="kd-runs-note">Nothing runs now, and nothing failed last.</p>
        )}
        {partly && <p className="kd-runs-note">Some runs couldn't be read. The Pipelines tab in Work says why.</p>}
      </div>
      <div className="kd-runs-foot">
        <span className="kd-runs-note">{passed.length > 0 && `${passed.length}${more} passed last`}</span>
        <Button variant="secondary" kbd={chips("pipelines.all")} onClick={() => onShow(null)}>
          See all in Work
        </Button>
      </div>
    </div>
  );
}
