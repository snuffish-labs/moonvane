// Help › Copy diagnostics (plan M2): what a bug report needs, as plain text for the clipboard. No Electron import:
// main passes the versions and the log in.

import type { SessionInfo } from "../sessions/sessions.js";

export type Versions = { app: string; electron: string; chrome: string; node: string; os: string };

/** Lines from the end of main's log: enough to hold the errors around a problem, short enough to paste. */
const LOG_LINES = 60;

/**
 * The report: versions, the sessions with their state and last error, what MoonVane used, where the logs are, and main's
 * latest lines.
 */
export function diagnostics(
  versions: Versions,
  sessions: SessionInfo[],
  performance: string[],
  logsDir: string,
  mainLog: string,
): string {
  const tail = mainLog.trimEnd().split("\n").slice(-LOG_LINES);
  return [
    `MoonVane ${versions.app}`,
    `Electron ${versions.electron}, Chrome ${versions.chrome}, Node ${versions.node}`,
    versions.os,
    "",
    "Sessions:",
    ...(sessions.length > 0 ? sessions.map(sessionLine) : ["  none"]),
    "",
    "Performance:",
    ...performance,
    "",
    `Logs: ${logsDir}`,
    "",
    `The last ${tail.length} lines of main.log:`,
    ...tail,
    "",
  ].join("\n");
}

function sessionLine(s: SessionInfo): string {
  const ended = s.exitCode === undefined ? "" : `, exit code ${s.exitCode}`;
  const error = s.error ? `\n    ${s.error.split("\n").join("\n    ")}` : "";
  return `  ${s.id} ${s.state} in ${s.cwd}${ended}${error}`;
}
