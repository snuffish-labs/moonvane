// What Copy diagnostics and Send feedback say of the record (plan PM2). A feedback report becomes an issue in a public
// repository, so this has numbers and MoonVane's own parts only: no session, program, folder or channel is named.

import type { RecordLine } from "./record.js";

const HOURS = 24;
export const SUMMARY_MS = HOURS * 3_600_000;

const percent = (cpu: number) => `${Math.round(cpu * 100)} %`;
const total = (line: RecordLine, of: "parts" | "sessions") => {
  const all = Object.values(line[of]);
  return { cpu: all.reduce((sum, { cpu }) => sum + cpu, 0), mb: all.reduce((sum, { mb }) => sum + mb, 0) };
};
const said = ({ cpu, mb }: { cpu: number; mb: number }) => `${percent(cpu)} of a core, ${mb} MB`;
const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b), 0);

/** `lines` are those of the last day, oldest first. */
export function summary(lines: readonly RecordLine[]): string[] {
  const last = lines.at(-1);
  if (!last) return ["  no readings yet"];
  const both = lines.map((line) => {
    const [app, sessions] = [total(line, "parts"), total(line, "sessions")];
    return { cpu: app.cpu + sessions.cpu, mb: app.mb + sessions.mb };
  });
  const slow = lines.flatMap((line) => line.slow.longest);
  const times = lines.reduce((sum, line) => sum + line.slow.times, 0);
  const longest = (where: string) => `${most(slow.filter((its) => its.where === where).map(({ ms }) => ms))} ms`;
  return [
    `  Last reading, ${last.at}:`,
    ...Object.entries(last.parts).map(([part, used]) => `    ${part}: ${said(used)}`),
    `    ${Object.keys(last.sessions).length} sessions: ${said(total(last, "sessions"))}`,
    `  The last ${HOURS} hours, ${lines.length} readings:`,
    `    most at once: ${percent(most(both.map(({ cpu }) => cpu)))} of a core, ${most(both.map(({ mb }) => mb))} MB`,
    `    stood still ${times} times: main ${longest("main")} at most, the window ${longest("window")}`,
  ];
}
