// Which commands run tests, and how many tests passed and failed, read from what the runner printed. No Node import,
// so the window can use it too.

/**
 * A command that runs tests: a package script named test or check, or a test runner by name. The rule is the
 * runner's own name, so a script with another name (`npm run verify`) isn't taken for one.
 */
const TEST_COMMAND =
  /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|check)\b|(?:npx\s+)?(?:vitest|jest|pytest|rspec|phpunit)\b|node\s+--test\b|go\s+test\b|cargo\s+test\b|dotnet\s+test\b|mvn\s+test\b|gradle\s+test\b|playwright\s+test\b)/;

export const isTestCommand = (command: string) => TEST_COMMAND.test(command);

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
