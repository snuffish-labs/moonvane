// Which commands run tests, and how many tests passed and failed, read from what the runner printed. No Node import,
// so the window can use it too.

/**
 * A command that runs tests: a package script named test or check, or a test runner by name. The rule is the
 * runner's own name, so a script with another name (`npm run verify`) isn't taken for one.
 */
const TEST_COMMAND =
  /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|check)\b|(?:npx\s+)?(?:vitest|jest|pytest|rspec|phpunit)\b|node\s+--test\b|go\s+test\b|cargo\s+test\b|dotnet\s+test\b|mvn\s+test\b|gradle\s+test\b|playwright\s+test\b)/;

export const isTestCommand = (command: string) => TEST_COMMAND.test(command);

/** The lines a runner ends with; lines for one file or one test don't match. */
const SUMMARY = [
  // vitest: `Tests  1 failed | 816 passed (817)`, jest: `Tests:       1 failed, 2 passed, 3 total`
  /^\s*Tests:?\s+(.*)$/,
  // cargo, a line for each crate: `test result: FAILED. 1 passed; 1 failed; 0 ignored`
  /^test result: (.*)$/,
  // pytest: `1 failed, 1 passed in 0.02s`, between = signs without -q
  /^(?:=+ )?(\d+ [a-z]+(?:, \d+ [a-z]+)*) in \d/,
  // Playwright, a line each: `  1 failed`, `  3 passed (5.1s)`
  /^\s+(\d+ (?:failed|passed))(?: \([\d.]+m?s?\))?$/,
];
/** node --test, a line each: `# pass 1`, `ℹ fail 0` */
const NODE = /^[#ℹ] (pass|fail) (\d+)$/;

/** A summary line in the words `n passed, n failed`; "" for any other line. */
function summaryOf(line: string): string {
  const node = NODE.exec(line);
  if (node) return `${node[2]} ${node[1]}ed`;
  return SUMMARY.map((re) => re.exec(line)?.[1]).find(Boolean) ?? "";
}

/** How many tests passed and failed, over all the summaries in `output`; null when it holds none. */
export function testCounts(output: string): { passed: number; failed: number } | null {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: runners colour their output with escape codes.
  const lines = output.replace(/\x1b\[[\d;]*m/g, "").split(/\r?\n/);
  const found = lines.map(summaryOf).join("\n");
  const total = (word: string) =>
    [...found.matchAll(new RegExp(`(\\d+) ${word}`, "g"))].reduce((sum, match) => sum + Number(match[1]), 0);
  if (!/\d+ (?:passed|failed)/.test(found)) return null;
  return { passed: total("passed"), failed: total("failed") };
}
