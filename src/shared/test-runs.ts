// Which commands run tests, and how many tests passed and failed, read from what the runner printed. No Node import,
// so the window can use it too.

/** A package manager's options that take the next word, such as the folder in `--prefix web`. */
const WITH_VALUE = "(?:--(?:prefix|dir|cwd|workspace|filter)|-[CFw]) ";
const OPTIONS = String.raw`(?:${WITH_VALUE}\S+ |(?!${WITH_VALUE})-\S+ )*`;

/**
 * What starts a run of tests: a package script named test or check, or a test runner by name. The rule is the
 * runner's own name, so a script with another name (`npm run verify`) isn't taken for one.
 */
const TEST_RUN = new RegExp(
  String.raw`^(?:(?:npm|pnpm|yarn|bun) ${OPTIONS}(?:run )?${OPTIONS}(?:test|check)\b|(?:\S*\/)?(?:vitest|jest|pytest|rspec|phpunit)(?:@\S*)?(?= |$)|node --test\b|(?:\S*\/)?(?:go|cargo|dotnet|mvn|gradle|playwright) test\b)`,
);

/**
 * A word that may stand before the runner: a variable, an option, a time or a count, the shell's own words, and what
 * runs another command.
 */
const BEFORE =
  /^(?:\w+=.*|-.*|\d.*|!|if|then|else|do|while|until|time|timeout|nice|env|exec|command|sudo|xargs|xvfb-run|npx|bunx|npm|pnpm|yarn|bun|run|dlx|cross-env|dotenv|c8|nyc|(?:\S*\/)?python[\d.]*|uv|poetry|pipenv|bundle)$/;

/** A container's command, up to the one it runs in there. */
const CONTAINER = /^docker(?:-compose| compose)? (?:exec|run)(?: -\S+)* \S+ /;
/** A shell told to run what is quoted after it. */
const SHELL = /\b(?:ba|z)?sh -\w*c (["'])([\s\S]*?)\1/g;
/** What only looks like a command: the text of a here-document, what is quoted, a comment. */
const HERE_DOCUMENT = /<<-?\s*(["']?)(\w+)\1(.*\n)(?:.*\n)*?\s*\2\b/g;
const TEXT = /"(?:\\[\s\S]|[^"\\])*"|'[^']*'|(?<=^|\s)#.*/gm;

function startsTests(part: string): boolean {
  const words = part.trim().replace(CONTAINER, "").split(/\s+/);
  for (const [at, word] of words.entries()) {
    if (TEST_RUN.test(words.slice(at).join(" "))) return true;
    // The word after an option can be its value: `npx -w web vitest`.
    if (!BEFORE.test(word) && !words[at - 1]?.startsWith("-")) return false;
  }
  return false;
}

/** Whether a command runs tests: one of the commands in it starts a run, and doesn't only name a runner. */
export const isTestCommand = (command: string) =>
  command
    .replaceAll("\\\n", " ")
    .replace(HERE_DOCUMENT, "$3")
    .replace(SHELL, ";$2;")
    .replace(TEXT, '""')
    .split(/[\n;&|(){}]/)
    .some(startsTests);

/** The line a run ends with; lines for one file or one test don't match. */
const SUMMARY = [
  // vitest: `Tests  1 failed | 816 passed (817)`, jest: `Tests:       1 failed, 2 passed, 3 total`
  /^\s*Tests:?\s+(.*)$/,
  // pytest: `1 failed, 1 passed in 0.02s`, between = signs without -q
  /^(?:=+ )?(\d+ [a-z]+(?:, \d+ [a-z]+)*) in \d/,
];
/** cargo, a line for each crate and its docs: `test result: FAILED. 1 passed; 1 failed; 0 ignored` */
const CARGO = /^test result: (.*)$/;
/** Playwright, a line each: `  1 failed`, `  3 passed (5.1s)` */
const PLAYWRIGHT = /^\s+(\d+ (?:failed|passed))(?: \([\d.]+m?s?\))?$/;
/** node --test, a line each: `# pass 1`, `ℹ fail 0` */
const NODE = /^[#ℹ] (pass|fail) (\d+)$/;
/** What went wrong outside the tests themselves: a file that didn't load, an error between them. */
const TROUBLE = /^\s*(?:Test Files|Test Suites:|Errors)\s+[1-9]\d* (?:failed|errors?)|\b[1-9]\d* errors?\b.* in \d/;
/** The line the session puts where it cut a long output. */
const CUT = /^…$/;

export type TestCounts = { passed: number; failed: number };

/**
 * How a session's work was checked since its last edit: tests ran after it and `count` passed, they ran and their
 * output doesn't say for sure how they went, the last run failed, or none ran since.
 */
export type Checked = { tests: "passed"; count: number } | { tests: "ran" } | { tests: "failed" } | { tests: "none" };

const numberIn = (text: string, word: string) => Number(new RegExp(`(\\d+) ${word}`).exec(text)?.[1] ?? 0);

function countsIn(texts: readonly string[]): TestCounts {
  const sum = (word: string) => texts.reduce((n, text) => n + numberIn(text, word), 0);
  return { passed: sum("passed"), failed: sum("failed") };
}

/** The runs in `lines`, each as the texts of its summary. */
function runsIn(lines: readonly string[]): string[][] {
  const texts = (re: RegExp) => lines.flatMap((line) => re.exec(line)?.[1] ?? []);
  const cargo = texts(CARGO);
  const node = lines.flatMap((line) => {
    const [, word, n] = NODE.exec(line) ?? [];
    return word ? [`${n} ${word}ed`] : [];
  });
  const pairs = [texts(PLAYWRIGHT), node].filter((own) => own.length > 0);
  // More than one of a word is more than one run.
  const split = pairs.flatMap((own) => (own.filter((t) => t.includes("passed")).length > 1 ? [own, own] : [own]));
  return [...SUMMARY.flatMap(texts).map((text) => [text]), ...(cargo.length > 0 ? [cargo] : []), ...split];
}

/**
 * How many tests passed and failed, from what one test run printed. Null when the output doesn't say for sure: no
 * summary MoonVane knows, more than one run (a retry, several packages), cargo's lines with some cut away, or no
 * failed test beside something else that went wrong.
 */
export function testCounts(output: string): TestCounts | null {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: runners colour their output with escape codes.
  const lines = output.replace(/\x1b\[[\d;]*m/g, "").split(/\r?\n/);
  const [run, another] = runsIn(lines);
  if (!run || another) return null;
  if (lines.some((l) => CUT.test(l)) && lines.some((l) => CARGO.test(l))) return null;
  const counts = countsIn(run);
  if (counts.passed + counts.failed === 0) return null;
  return counts.failed === 0 && lines.some((l) => TROUBLE.test(l)) ? null : counts;
}
