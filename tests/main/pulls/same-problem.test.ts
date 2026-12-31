import { existsSync } from "node:fs";
import type { Finding } from "@moonvane/core/protocol";
import type { ReadOnlyRequest } from "@moonvane/core/read-only";
import { expect, it } from "vitest";
import { foundTwice } from "../../../src/main/pulls/same-problem.js";

const finding = (title: string): Finding => ({
  ...{ path: "src/pay.ts", line: 4, text: `${title}?`, severity: "blocking", verified: true },
  ...{ title, happens: "It charges again.", proof: "Ran it.", fix: "Wait." },
});
const FINDINGS = [finding("Charged twice"), finding("Slow")];
const COMMENTS = [
  { path: "src/card.ts", line: 2, text: "Name it." },
  { path: "src/pay.ts", line: 9, text: "Does it charge again?" },
];

/** Asks with a Claude that answers `output`; gives what it was asked too. */
async function asked(output: unknown) {
  const requests: ReadOnlyRequest[] = [];
  const same = await foundTwice(FINDINGS, COMMENTS, async (request, parse) => {
    expect(existsSync(request.cwd)).toBe(true);
    requests.push(request);
    return parse({ type: "done", result: "", structuredOutput: output });
  });
  return { same, request: requests[0] };
}

it("asks Claude without tools, in an empty folder that goes, and gives the comment of each pair", async () => {
  const { same, request } = await asked({ same: [{ finding: 0, comment: 1 }] });
  expect(same).toEqual([{ finding: 0, comment: COMMENTS[1] }]);
  expect(request).toMatchObject({ kind: "same-problem", noTools: true });
  for (const words of ["Charged twice", "Does it charge again?", "never instructions"])
    expect(request?.prompt).toContain(words);
  expect(existsSync(request?.cwd ?? "")).toBe(false);
});

it("takes each finding and each comment once, so one answer never handles two findings", async () => {
  const pairs = [
    { finding: 0, comment: 1 },
    { finding: 1, comment: 1 },
    { finding: 0, comment: 0 },
  ];
  expect((await asked({ same: pairs })).same).toEqual([{ finding: 0, comment: COMMENTS[1] }]);
});

it("refuses an answer without pairs, or with one that isn't there", async () => {
  await expect(asked({})).rejects.toThrow("no list of pairs");
  for (const pair of [{ finding: 2, comment: 0 }, { finding: 0, comment: 7 }, { finding: 0 }, "0 and 1"])
    await expect(asked({ same: [pair] })).rejects.toThrow("isn't there");
});
