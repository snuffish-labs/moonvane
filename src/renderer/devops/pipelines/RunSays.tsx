// What a run did (board PI-runs): its jobs with their steps, the log of one of them, and for one that failed why, and a
// session that fixes it. The panel beside the list and the run's own page show the same.

import type { CauseState, ExplainedBuild, FailedStep } from "@moonvane/azure-devops/protocol";
import {
  failedPart,
  isGoing,
  type PipelineRun,
  type RunDetails,
  type RunJob,
  type RunLog,
  type RunPart,
  runKey,
} from "@moonvane/pulls/protocol";
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import type { PipelinesBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Divider } from "../../../ui/components/Divider.js";
import { isKey, useKeys } from "../../bound-keys.js";
import { HelpMark } from "../../help/HelpMark.js";
import { useRestFocus } from "../../list/rest-focus.js";
import { usePanelSize, useWidth } from "../../panel-size.js";
import { LogText } from "../../parts/FailedBuild.js";
import { hostOf, onGitHub } from "../host.js";
import { BesideList } from "../ItemPanel.js";
import { Person } from "../item/people.js";
import { isOurs, pressedIn } from "../ours.js";
import { branchOf, lasted, type Part } from "./groups.js";
import { RunRing, STATE_WORDS } from "./RunRing.js";
import { type Loaded, useJobs, useLog, useWhy } from "./useRun.js";

export type RunProps = {
  run: PipelineRun;
  bridge: PipelinesBridge;
  /** How many times the runs were read: one that goes on is read again with them. */
  reads: number;
  /** Work's view, whose keys the run answers to. */
  root: RefObject<HTMLElement | null>;
  /** Prepares a session that fixes it. */
  onFix: (build: ExplainedBuild, step: FailedStep) => void;
  /** Opens the re-run confirmation sheet for a failed run (plan PA3). */
  onRerun?: (run: PipelineRun) => void;
  /** Opens the cancel confirmation sheet for an active run (plan PA3). */
  onCancel?: (run: PipelineRun) => void;
};

/** How long a pick rests before its jobs are read. */
const SETTLE_MS = 250;

/** `web-ci · #12 · failed`; the number and the state where the title is the pipeline's name. */
const numbered = (run: PipelineRun) =>
  [
    ...(run.title === run.pipeline ? [] : [run.pipeline]),
    /^\d+$/.test(run.number) ? `#${run.number}` : run.number,
    STATE_WORDS[run.state],
  ].join(" · ");

/** The run as a failed build on a branch of yours, which is what a session is prepared from. */
function buildOf(run: PipelineRun, cause: CauseState | null): ExplainedBuild {
  const { organization, project, repositoryId, repository, id, pipeline, pull, url } = run;
  return {
    ...{ organization, project, repositoryId, repository, id, pipeline, pull, url },
    ...{ branch: run.branch ?? branchOf(run), items: [], commit: run.commit ?? "", finished: run.finished ?? "" },
    ...{ step: null, cause },
  };
}

/** The part whose log shows: the one you picked, else the one that says why the run failed. */
function shownPart(jobs: readonly RunJob[], picked: Part | null) {
  const partOf = (part: Part) => {
    const job = jobs.find((j) => j.id === part.job);
    const its = part.step === null ? job : job?.steps.find((s) => s.id === part.step);
    return its ? { part, its } : null;
  };
  const failed = failedPart(jobs);
  // A run that is tried again has other jobs than the one you picked.
  return (picked && partOf(picked)) || (failed && partOf({ job: failed.job.id, step: failed.step?.id ?? null }));
}

/** What can be done about a run; null for what can't. */
type Ways = {
  fix: (() => void) | null;
  why: (() => void) | null;
  rerun: (() => void) | null;
  cancel: (() => void) | null;
};

/** A run's keys: S fixes it, W asks why it failed, R re-runs a failed run, X cancels an active run, O opens it there. */
function useRunKeys(root: RunProps["root"], { url }: PipelineRun, { fix, why, rerun, cancel }: Ways) {
  const does = {
    "devops.start": fix,
    "devops.why": why,
    "pipelines.rerun": rerun,
    "pipelines.cancel": cancel,
    "devops.log": () => window.open(url, "_blank", "noopener"),
  };
  const latest = useRef(does);
  latest.current = does;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !pressedIn(e, root.current)) return;
      const id = (["devops.start", "devops.why", "pipelines.rerun", "pipelines.cancel", "devops.log"] as const).find(
        (one) => isKey(e, one),
      );
      const act = id && latest.current[id];
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root]);
}

function PartLine(props: {
  part: RunPart;
  done?: { done: number; of: number };
  picked: boolean;
  /** Set for a job: whether its steps show. */
  open?: boolean | undefined;
  onPress: (() => void) | null;
}) {
  const { part, done, picked, open, onPress } = props;
  const time =
    part.state === "skipped" || part.state === "queued" ? STATE_WORDS[part.state] : lasted(part.started, part.finished);
  const line = (
    <>
      <RunRing state={part.state} jobs={done ?? null} size={open === undefined ? 12 : 14} />
      <span className="kd-run-part-name">{part.name}</span>
      <span className="kd-sr-only">{STATE_WORDS[part.state]}</span>
      <span className="kd-item-mono">{time}</span>
    </>
  );
  const at = { className: "kd-run-part", "data-state": part.state, "data-step": open === undefined || undefined };
  if (!onPress) return <div {...at}>{line}</div>;
  return (
    <button type="button" {...at} aria-expanded={open} aria-current={picked || undefined} onClick={onPress}>
      {line}
    </button>
  );
}

const over = (part: RunPart) => part.state !== "queued" && part.state !== "running";

/** What stands over the jobs: how many there are and what is worth knowing of them. */
function jobsTitle(run: PipelineRun, jobs: readonly RunJob[]): string {
  const failed = jobs.filter((j) => j.state === "failed").length;
  if (failed > 0) return `Jobs, ${failed} of ${jobs.length} failed`;
  if (isGoing(run)) return `Jobs, ${jobs.filter(over).length} of ${jobs.length} done`;
  return `Jobs, ${jobs.length}`;
}

function Jobs(props: { run: PipelineRun; jobs: readonly RunJob[]; shown: Part | null; onPick: (part: Part) => void }) {
  const { run, jobs, shown, onPick } = props;
  /** The jobs you folded (false) or opened; the one whose log shows is open until you fold it. */
  const [folds, setFolds] = useState<Readonly<Record<string, boolean>>>({});
  const openHere = (job: RunJob) => folds[job.id] ?? job.id === shown?.job;
  const waits = jobs.some((j) => openHere(j) && !j.log && !over(j) && j.steps.length > 0);
  return (
    <section className="kd-run-list">
      <h3 className="kd-item-caps">{jobsTitle(run, jobs)}</h3>
      {jobs.length === 0 && <p className="kd-item-note">No job has started yet.</p>}
      <ul className="kd-run-jobs" aria-label="Jobs">
        {jobs.map((job) => {
          const open = openHere(job);
          const steps = job.steps.length > 0;
          const press = () => {
            if (steps) setFolds((was) => ({ ...was, [job.id]: !open }));
            else onPick({ job: job.id, step: null });
          };
          return (
            <li key={job.id}>
              <PartLine
                part={job}
                done={{ done: job.steps.filter(over).length, of: job.steps.length }}
                open={open && steps}
                picked={shown?.job === job.id && shown.step === null}
                onPress={steps || job.log ? press : null}
              />
              {open && steps && (
                <ul aria-label={`Steps of ${job.name}`}>
                  {job.steps.map((step) => (
                    <li key={step.id}>
                      <PartLine
                        part={step}
                        picked={shown?.job === job.id && shown.step === step.id}
                        onPress={step.log ? () => onPick({ job: job.id, step: step.id }) : null}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {waits && onGitHub(run) && <p className="kd-item-note">GitHub gives a job's log when the job ends.</p>}
    </section>
  );
}

/** Why it failed, as Claude read it, once you have asked. */
function Why({ cause }: { cause: CauseState | null }) {
  if (cause === null) return null;
  if (cause.state === "reading")
    return (
      <p className="kd-item-note" role="status">
        Claude is reading the log…
      </p>
    );
  if (cause.state === "failed") return <p className="kd-item-error">Claude couldn't read the log: {cause.error}</p>;
  return <p role="status">{cause.cause.why}</p>;
}

function Log(props: { run: PipelineRun; part: RunPart; log: Loaded<RunLog>; whole: boolean }) {
  const { run, part, log, whole } = props;
  return (
    <section className="kd-run-said" aria-label={`Log of ${part.name}`}>
      <h3 className="kd-item-caps">{part.name}</h3>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: beside the jobs the log scrolls by itself, also with the keys. */}
      <div className="kd-run-log" tabIndex={whole ? 0 : undefined}>
        {log.state === "reading" && <p className="kd-item-note">Reading its log…</p>}
        {log.state === "failed" && <p className="kd-item-error">Couldn't read its log: {log.error}</p>}
        {log.state === "read" &&
          (log.it.log.trim() === "" ? (
            <p className="kd-item-note">It wrote nothing to its log.</p>
          ) : (
            <LogText log={log.it.log} whole={whole} />
          ))}
        {whole && log.state === "read" && log.it.cut && (
          <p className="kd-item-note">This is a part of a long log. {hostOf(run)} has all of it.</p>
        )}
      </div>
    </section>
  );
}

/** What can be done about a run, once its jobs and the log are read. */
function useWays(
  props: RunProps,
  details: RunDetails | null,
  shown: ReturnType<typeof shownPart>,
  log: Loaded<RunLog>,
) {
  const { run, bridge, onFix, onRerun, onCancel } = props;
  const { causeOf, ask } = useWhy(bridge, run);
  const failed = details?.claudeReads && shown?.its.state === "failed" ? shown.part : null;
  const cause = failed && causeOf(failed);
  const it = log.state === "read" ? log.it : null;
  return {
    cause,
    fix: failed && it ? () => onFix(buildOf(run, cause), { ...it, page: "" }) : null,
    why: failed && shown?.its.log && (cause === null || cause.state === "failed") ? () => ask(failed) : null,
    rerun: run.state === "failed" && onRerun ? () => onRerun(run) : null,
    cancel: isGoing(run) && onCancel ? () => onCancel(run) : null,
  };
}

/** Who it ran for, where, and the way to it there. */
function Who({ run }: { run: PipelineRun }) {
  const { scheduled, by, pull, commit } = run;
  const at = pull === null && !scheduled ? `push to ${branchOf(run)}` : branchOf(run);
  const facts = [scheduled ? "On a schedule" : by, at, commit?.slice(0, 7)].filter(Boolean);
  return (
    <p className="kd-item-panel-who">
      {!scheduled && <Person person={{ id: by, name: by }} />}
      <span>
        {facts.join(" · ")} ·{" "}
        <a href={run.url} target="_blank" rel="noreferrer noopener">
          {hostOf(run)} ↗
        </a>
      </span>
    </p>
  );
}

function Does({ fix, why, rerun, cancel }: Ways) {
  const chips = useKeys();
  if (!fix && !why && !rerun && !cancel) return null;
  return (
    <div className="kd-item-panel-does">
      {fix && (
        <Button variant="primary" kbd={chips("devops.start")} onClick={fix}>
          Fix in a session
        </Button>
      )}
      {why && (
        <Button variant="secondary" kbd={chips("devops.why")} onClick={why}>
          Why did it fail?
        </Button>
      )}
      {rerun && (
        <Button variant="secondary" kbd={chips("pipelines.rerun")} onClick={rerun}>
          Re-run…
        </Button>
      )}
      {cancel && (
        <Button variant="secondary" kbd={chips("pipelines.cancel")} onClick={cancel}>
          Cancel run…
        </Button>
      )}
    </div>
  );
}

/** The jobs' width beside the log, in pixels, and what the log keeps (DESIGN.md › Divider). */
const JOBS = { usual: 480, min: 320, max: 696, log: 600 };

/** The jobs and the log of the picked one: on a wide page (`whole`) side by side, with a divider that CSS shows then. */
function Read({ whole, jobs, log }: { whole: boolean; jobs: ReactNode; log: ReactNode }) {
  const read = useRef<HTMLDivElement>(null);
  const width = useWidth(read);
  const room = width === 0 ? JOBS.max : width - JOBS.log;
  const size = usePanelSize("devops-run-jobs", {
    ...JOBS,
    max: Math.max(JOBS.min, Math.min(JOBS.max, room)),
  });
  return (
    <div ref={read} className="kd-run-read" style={{ "--run-jobs": `${size.value}px` } as CSSProperties}>
      {jobs}
      {whole && log && <Divider {...size} className="kd-run-divider" what="jobs" dir="row" step={16} />}
      {log}
    </div>
  );
}

/** `whole`: on its own page, with all that was kept of the log. */
function RunSays({ whole, ...props }: RunProps & { whole: boolean }) {
  const { run, bridge, reads, root } = props;
  const jobs = useJobs(bridge, run, reads, whole ? 0 : SETTLE_MS);
  const [picked, setPicked] = useState<Part | null>(null);
  const details = jobs.state === "read" ? jobs.it : null;
  const shown = details && shownPart(details.jobs, picked);
  const its = shown?.its.log ? shown : null;
  const log = useLog(bridge, run, its && its.part, its ? its.its.state : "", reads);
  const { cause, ...ways } = useWays(props, details, shown, log);
  useRunKeys(root, run, ways);
  return (
    <>
      <h2>
        {run.title}
        <HelpMark part="devops.runs" />
      </h2>
      <Who run={run} />
      <Does {...ways} />
      {run.state === "failed" && details?.claudeReads === false && (
        <p className="kd-item-note">
          Claude may not read this repository's code, so it can't fix this or say why it failed.
        </p>
      )}
      <Why cause={cause} />
      <Read
        whole={whole}
        jobs={<JobsRead {...{ run, jobs }} shown={shown && shown.part} onPick={setPicked} />}
        // By its key each log starts at its top.
        log={its && <Log key={`${its.part.job} ${its.part.step}`} run={run} part={its.its} log={log} whole={whole} />}
      />
    </>
  );
}

function JobsRead({ jobs, ...rest }: Omit<ComponentProps<typeof Jobs>, "jobs"> & { jobs: Loaded<RunDetails> }) {
  if (jobs.state === "reading") return <p className="kd-item-note">Reading its jobs…</p>;
  if (jobs.state === "failed") return <p className="kd-item-error">Couldn't read its jobs: {jobs.error}</p>;
  return <Jobs {...rest} jobs={jobs.it.jobs} />;
}

/** The run's own words in its head: where it ran, and its number and state. */
const Named = ({ run }: { run: PipelineRun }) => (
  <>
    <RunRing state={run.state} jobs={run.jobs} />
    <span className="kd-list-place">{run.repository}</span>
    <span className="kd-list-number">{numbered(run)}</span>
  </>
);

/** The picked run beside the list. */
export function RunPanel(props: RunProps & { onOpen: () => void; onRest: () => void }) {
  const { onOpen, onRest, ...rest } = props;
  const onMouseDown = useRestFocus(onRest);
  return (
    <BesideList>
      <aside className="kd-item-panel kd-run" aria-label={props.run.title} tabIndex={-1} onMouseDown={onMouseDown}>
        <header>
          <Named run={props.run} />
          <Button variant="quiet" kbd="↵" onClick={onOpen}>
            Open
          </Button>
        </header>
        <RunSays key={runKey(props.run)} {...rest} whole={false} />
      </aside>
    </BesideList>
  );
}

/** The run in place of the list, with the whole log. */
export function RunPage(props: RunProps & { onBack: () => void }) {
  const { onBack, ...rest } = props;
  const back = useRef(onBack);
  back.current = onBack;
  const { root } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !isOurs(e, root.current)) return;
      e.preventDefault();
      back.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root]);
  return (
    <section className="kd-run kd-run-page" aria-label={props.run.title} tabIndex={-1} data-view-focus="">
      <header className="kd-item-head">
        <Button variant="quiet" kbd="Esc" onClick={onBack}>
          Pipelines
        </Button>
        <Named run={props.run} />
      </header>
      <div>
        <RunSays {...rest} whole />
      </div>
    </section>
  );
}
