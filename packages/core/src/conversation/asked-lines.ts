// A question about lines of a diff, as the message Claude gets says it (`src/renderer/review/question.ts` writes it): one
// line that names them, their code in a fence when it goes with them, `JUST_ASKING` where Claude could take the question
// for a task, then the question. Pure.

export interface AskedLines {
  path: string;
  line: number;
  /** The last of several. */
  end?: number;
  /** The lines are the diff's old ones. */
  removed: boolean;
  /** What the lines read, null when the message only names them. */
  code: string | null;
  question: string;
}

/** For a session that works on the code: a question is no order to change it. */
export const JUST_ASKING = "If this is a question, just answer it. Change something only if I ask for a change here.";
/** It, and what it was until 2026-12-30, which stands in conversations from before. */
const ASKINGS = [JUST_ASKING, "This is a question: answer it, and change nothing unless I ask you to."];

const HEAD =
  "^About (?:`(?<path>[^`\\n]+)`|(?<ticks>``+) (?<ticked>[^\\n]+?) \\k<ticks>), (?<removed>removed )?lines? (?<line>\\d+)(?:–(?<end>\\d+))?";
const ABOUT = new RegExp(`${HEAD}(?:, which reads?:\\n\\n(?<fence>\`{3,})\\n(?<code>[\\s\\S]*?)\\n\\k<fence>|:)\\n\\n`);
/** The same on one line, as Claude Code names a session by its first message, and cut short where that is long. */
const NAMED = new RegExp(`${HEAD}(?:, which reads?:\\s+(?<fence>\`{3,})\\s[\\s\\S]*?\\s\\k<fence>\\s|:\\s)`);
const CUT = new RegExp(`${HEAD}, which read`);

/** A run of backticks longer than any in `text`, so none of them ends what it stands around. */
export const ticksAround = (text: string, least: number): string =>
  "`".repeat(Math.max(least - 1, ...(text.match(/`+/g) ?? []).map((ticks) => ticks.length)) + 1);

/** A path as `askedLines` reads it back, whatever backticks its name has. */
export function pathInTicks(path: string): string {
  const ticks = ticksAround(path, 1);
  return ticks === "`" ? `\`${path}\`` : `${ticks} ${path} ${ticks}`;
}

/** The lines `text` asks about and the question; null for any other message. */
export function askedLines(text: string): AskedLines | null {
  const match = ABOUT.exec(text);
  if (!match?.groups) return null;
  const { path, ticked, removed, line, end, code } = match.groups;
  const rest = text.slice(match[0].length);
  const asking = ASKINGS.find((line) => rest.startsWith(`${line}\n\n`));
  return {
    path: path ?? ticked ?? "",
    line: Number(line),
    ...(end ? { end: Number(end) } : {}),
    removed: removed !== undefined,
    code: code ?? null,
    question: asking ? rest.slice(asking.length + 2) : rest,
  };
}

/** A session's name without the lines its first message asks about: the question, or where Claude Code cut it, the place. */
export function withoutLines(name: string): string {
  const said = name.replace(NAMED, "").trim();
  const question = ASKINGS.reduce((words, line) => words.replace(line, ""), said).trim();
  // Cut within that line, it holds no word of the question.
  const isCut = question === "" || ASKINGS.some((line) => line.startsWith(question.replace(/(?:…|\.{3})$/, "")));
  if (said !== name.trim() && !isCut) return question;
  const cut = CUT.exec(name)?.groups;
  if (!cut) return name;
  const file = (cut.path ?? cut.ticked ?? "").split("/").at(-1);
  return `A question about ${file} ${cut.line}${cut.end ? `–${cut.end}` : ""}`;
}
