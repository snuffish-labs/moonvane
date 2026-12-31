// How the pipelines do, in the title bar of every view (board PI-short): how many failed last and how many run now, and
// under it a short list of them that leads to Work's Pipelines tab. The list loads once you open it.

import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Suspense, useEffect, useState } from "react";
import type { Place } from "../../../shared/place.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { useKeys } from "../../bound-keys.js";
import { lazyView } from "../../lazy-view.js";
import { inPlace } from "../host.js";
import { groupRuns, type RunGroups, standsIn } from "./groups.js";
import { RunRing } from "./RunRing.js";
import type { Runs } from "./usePipelines.js";
import "./runs-button.css";

const RunsList = lazyView(async () => (await import("./RunsList.js")).RunsList);

/** The worst there is: a failure, then what runs, by all the jobs that have ended, then what waits or isn't known. */
function Ring({ going, failed, allPassed }: RunGroups & { allPassed: boolean }) {
  if (failed.length > 0) return <RunRing state="failed" size={12} />;
  const runs = going.filter((r) => r.state === "running");
  if (runs.length === 0) return <RunRing state={allPassed ? "passed" : "queued"} size={12} />;
  const jobs = runs.flatMap((r) => r.jobs ?? []);
  const sum = (count: (j: { done: number; of: number }) => number) => jobs.reduce((n, j) => n + count(j), 0);
  return <RunRing state="running" jobs={{ done: sum((j) => j.done), of: sum((j) => j.of) }} size={12} />;
}

/** Stands in `RunsInBar`, which shows it once there are runs and opens it by its key. */
export function RunsButton(props: {
  runs: Runs;
  /** The place whose runs alone count, null for all of them. */
  place: Place | null;
  now: number;
  mac: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Shows a run in the Pipelines tab, by `runKey`; null shows the tab. */
  onShow: (run: string | null) => void;
  onError: (message: string) => void;
}) {
  const { runs, place, now, mac, open, onOpen, onShow, onError } = props;
  const chips = useKeys(mac);
  const items = runs.state === "synced" ? inPlace(runs.items, place) : [];
  // The view it went to has the focus then, not the button.
  const [went, setWent] = useState(false);
  useEffect(() => {
    if (open) setWent(false);
  }, [open]);
  if (runs.state !== "synced") return null;
  const partly = runs.failures.length > 0 || runs.error !== null || runs.offline;
  const groups = groupRuns(items);
  const { failed, running, waits, passed } = standsIn(groups, partly);
  const words = [failed, running ?? (failed ? null : waits)].filter(Boolean).join(" · ") || passed;
  const show = (run: string | null) => {
    setWent(true);
    onOpen(false);
    onShow(run);
  };
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger className="kd-button kd-runs-button" data-variant="secondary">
        <Ring {...groups} allPassed={passed !== null} />
        <span>
          {words && <span className="kd-sr-only">Pipelines: </span>}
          {words ?? "Pipelines"}
        </span>
        <Kbd keys={chips("window.pipelines")} />
      </PopoverTrigger>
      <PopoverContent
        className="kd-runs"
        side="bottom"
        align="end"
        sideOffset={4}
        initialFocus={groups.going.length + groups.failed.length > 0 ? ".kd-runs-row" : ".kd-runs-page"}
        finalFocus={went ? "none" : "trigger"}
      >
        <Suspense fallback={null}>
          <RunsList {...{ groups, place, now, mac, partly, onError }} onShow={show} onClose={() => onOpen(false)} />
        </Suspense>
      </PopoverContent>
    </Popover>
  );
}
