import type { ExplainedBuild, FailedStep } from "@moonvane/azure-devops/protocol";
import { isIssue } from "@moonvane/github/protocol";
import "./build.css";

/** The lines of the log shown: those before its first error, which say what went wrong, and that error with the ones after. */
const BEFORE = 9;
const AFTER = 6;
const MARK = /^##\[\w+\]/;
/** The runner's own error, or the mark a test runner puts at a test that failed. */
const ERROR = /^(##\[error\]|\s*[✗✕✖×] |\s*FAIL )/;

type Line = { text: string; error: boolean };
const lineOf = (l: string): Line => ({ text: l.replace(MARK, ""), error: ERROR.test(l) });
// The runner says where each step starts and ends, which the card says too.
const saidIn = (log: string) => log.split("\n").filter((l) => !l.startsWith("##[section]"));
const linesOf = (log: string) => saidIn(log).map(lineOf);

function excerpt(log: string): Line[] {
  const lines = saidIn(log);
  const marked = lines.findIndex((l) => l.startsWith("##[error]"));
  const first = marked === -1 ? lines.length : marked;
  return lines.slice(Math.max(0, first - BEFORE), first + AFTER).map(lineOf);
}

/** Why it failed, or why that isn't known. */
export function whyOf({ organization, elsewhere, step, cause }: ExplainedBuild): string {
  if (elsewhere) return "Another service ran this check, and only its own page says why it failed.";
  const where = isIssue({ organization }) ? "on GitHub" : "in Azure DevOps";
  if (!step) return `None of its steps failed, so there is no log to read. Its page ${where} says more.`;
  if ("error" in step) return `Its log couldn't be read: ${step.error}`;
  if (cause === null) return "Claude may not read this repository's code, so it hasn't read the log.";
  if (cause.state === "reading") return "Claude is reading the log.";
  return cause.state === "read" ? cause.cause.why : `Claude couldn't read the log: ${cause.error}`;
}

/** The failed step's log where it ran, or the build's page when there is no step to show. */
export const logUrl = ({ url, step }: ExplainedBuild): string => (step && "page" in step ? `${url}${step.page}` : url);

/** What the way to it is called: its log, or its page when no log could be read. */
export const buildWay = ({ elsewhere, step }: ExplainedBuild) =>
  elsewhere ? "Open the check" : step && "log" in step ? "Open the log" : "Open the build";

/** The step a session can fix the build from: Claude may read the code, and there is a log to go by. */
export const fixable = ({ step, cause }: ExplainedBuild): FailedStep | null =>
  cause !== null && step && "log" in step ? step : null;

/** The log around the failure, or nothing when it couldn't be read. */
export function BuildLog({ build: { step } }: { build: ExplainedBuild }) {
  return step && "log" in step ? <LogText log={step.log} /> : null;
}

/** A log around its first error, or its end without one; `whole` for all of it. */
export function LogText({ log, whole = false }: { log: string; whole?: boolean }) {
  return (
    <pre className="kd-build-log">
      {(whole ? linesOf(log) : excerpt(log)).map(({ text, error }, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a log never move.
        <span key={i} data-error={error || undefined}>
          {text}
          {"\n"}
        </span>
      ))}
    </pre>
  );
}
