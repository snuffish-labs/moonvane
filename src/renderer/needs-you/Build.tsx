import type { ExplainedBuild, FailedStep } from "@moonvane/azure-devops/protocol";
import { buildWords } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { useAnswerKey } from "../chat/answer-key.js";
import { modKey } from "../keys.js";
import "./build.css";

/** The lines of the log shown: those before its first error, which say what went wrong, and that error with the ones after. */
const BEFORE = 9;
const AFTER = 6;
const MARK = /^##\[\w+\]/;
/** The runner's own error, or the mark a test runner puts at a test that failed. */
const ERROR = /^(##\[error\]|\s*[✗✕✖×] |\s*FAIL )/;

function excerpt(log: string): { text: string; error: boolean }[] {
  // The runner says where each step starts and ends, which the card says too.
  const lines = log.split("\n").filter((l) => !l.startsWith("##[section]"));
  const marked = lines.findIndex((l) => l.startsWith("##[error]"));
  const first = marked === -1 ? lines.length : marked;
  return lines
    .slice(Math.max(0, first - BEFORE), first + AFTER)
    .map((l) => ({ text: l.replace(MARK, ""), error: ERROR.test(l) }));
}

/** Why it failed, or why that isn't known. */
export function whyOf({ step, cause }: ExplainedBuild): string {
  if (!step) return "None of its steps failed, so there is no log to read. Its page in Azure DevOps says more.";
  if ("error" in step) return `Its log couldn't be read: ${step.error}`;
  if (cause === null) return "Claude may not read this repository's code, so it hasn't read the log.";
  if (cause.state === "reading") return "Claude is reading the log.";
  return cause.state === "read" ? cause.cause.why : `Claude couldn't read the log: ${cause.error}`;
}

/** The failed step's log in Azure DevOps, or the build's page when there is no step to show. */
export const logUrl = ({ url, step }: ExplainedBuild): string => (step && "page" in step ? `${url}${step.page}` : url);

/** What the way to it is called: its log, or its page when no log could be read. */
export const buildWay = ({ step }: ExplainedBuild) => (step && "log" in step ? "Open the log" : "Open the build");

/** The step a session can fix the build from: Claude may read the code, and there is a log to go by. */
export const fixable = ({ step, cause }: ExplainedBuild): FailedStep | null =>
  cause !== null && step && "log" in step ? step : null;

/** The log around the failure, or nothing when it couldn't be read. */
export function BuildLog({ build: { step } }: { build: ExplainedBuild }) {
  if (!step || !("log" in step)) return null;
  return (
    <pre className="kd-build-log">
      {excerpt(step.log).map(({ text, error }, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a log never move.
        <span key={i} data-error={error || undefined}>
          {text}
          {"\n"}
        </span>
      ))}
    </pre>
  );
}

/** The open build: what went wrong, why, and the log around it. */
export function BuildView(props: {
  build: ExplainedBuild;
  /** False while a sheet has the keys. */
  keys: boolean;
  mac: boolean;
  onFix: (build: ExplainedBuild, step: FailedStep) => void;
  skip: (() => void) | null;
}) {
  const { build, keys, mac, onFix, skip } = props;
  const step = fixable(build);
  const fix = () => step && onFix(build, step);
  useAnswerKey(keys && step !== null, mac, fix);
  return (
    <>
      <h2 className="kd-needs-said-to-you">{buildWords(build)}</h2>
      <p className="kd-needs-why">{whyOf(build)}</p>
      <BuildLog build={build} />
      <div className="kd-needs-actions" data-spread="">
        <a className="kd-button" data-variant="quiet" href={logUrl(build)} target="_blank" rel="noreferrer">
          {buildWay(build)} ↗
          <Kbd keys="O" />
        </a>
        <span>
          {skip && (
            <Button variant="secondary" kbd="S" onClick={skip}>
              Skip
            </Button>
          )}
          {step && (
            <Button variant="primary" kbd={modKey(mac, "↵")} onClick={fix}>
              Fix in a session
            </Button>
          )}
        </span>
      </div>
    </>
  );
}
