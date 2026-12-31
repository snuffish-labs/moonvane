// What a review skill found in a session's own changes, as the session keeps it (plan RV6). No Electron import.

import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { Finding } from "@moonvane/core/protocol";
import type { OwnFinding } from "../../shared/findings.js";

/** Longer lines aren't kept: in a minified file one can be the whole of it. */
const LONGEST = 1000;

/** The line a finding is on, so that it can be found again once Claude has moved it; null when it can't be read. */
async function lineOf(root: string, { path, line }: Finding): Promise<string | null> {
  const file = resolve(root, path);
  const from = relative(root, file);
  if (from.startsWith("..") || isAbsolute(from)) return null;
  // A review also finds what is wrong with a file that isn't there, such as a missing test.
  const text = await readFile(file, "utf8").catch(() => null);
  const its = text?.split(/\r?\n/)[line - 1];
  return its !== undefined && its.length <= LONGEST ? its : null;
}

/** Those in the checkout at `root`, with what blocks and what should be fixed ticked. */
export const ownFindings = (root: string, findings: readonly Finding[]): Promise<OwnFinding[]> =>
  Promise.all(
    findings.map(async (f) => {
      const before = await lineOf(root, f);
      return { ...f, ticked: f.severity !== "minor", ...(before !== null && { before: [before] }) };
    }),
  );
