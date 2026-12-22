// A past decision as a Markdown decision record, in the shape docs/decisions/ uses, for the user to paste where their
// repository keeps such records (decision 0044).

import type { PastDecision } from "../../shared/ipc.js";

/**
 * Text from Claude or the user as one line of Markdown that can't become anything else: no new block, link, image,
 * HTML or emphasis. Paired backticks stay, so code still reads as code; inside them nothing needs an escape.
 */
function inline(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  const plain = (s: string) => s.replace(/[\\`*_<[\]]/g, "\\$&");
  const parts = line.split("`");
  // An odd count, or two backticks together, isn't plain code spans: escape them all.
  if (parts.length % 2 === 0 || parts.slice(1, -1).includes("")) return plain(line);
  return parts.map((part, i) => (i % 2 === 1 ? `\`${part}\`` : plain(part))).join("");
}

const bullets = (lines: readonly string[]) => lines.map((l) => `- ${l}`).join("\n");

/** The decision `d`, made in the session called `sessionTitle`, as a decision record without a number. */
export function decisionRecord(d: PastDecision, sessionTitle: string): string {
  const r = d.recommendation;
  const taken = d.options.filter((o) => o.picked);
  // The cost is what Claude's recommendation costs, so it only follows from the decision when that was the pick.
  const agreed = r !== null && d.picked.includes(r.choice);
  const cost = r?.cost ? [`Cost: ${inline(r.cost)}`] : [];
  const context = [
    `Decided in the Claude Code session "${inline(sessionTitle)}".`,
    ...(r ? [`Claude recommended ${inline(r.choice)}${r.confidence ? ` with ${r.confidence} confidence` : ""}.`] : []),
    ...(r?.why ? [`Why: ${inline(r.why)}`] : []),
    ...(agreed ? [] : cost),
  ];
  const decision = [
    d.picked.length > 0 ? `Picked: ${d.picked.map(inline).join(", ")}` : "No option was picked.",
    ...(d.note ? [`Note: ${inline(d.note)}`] : []),
    ...d.comments.map((c) => `Comment: ${inline(c)}`),
  ];
  const options = d.options.flatMap((o) => [
    `- **${inline(o.title)}**${o.picked ? " (picked)" : ""}`,
    ...o.pros.map((p) => `  - For: ${inline(p)}`),
    ...o.cons.map((c) => `  - Against: ${inline(c)}`),
  ]);
  const consequences = [
    ...taken.flatMap((o) => [
      ...o.pros.map((p) => `Gain: ${inline(p)}`),
      ...o.cons.map((c) => `Trade-off: ${inline(c)}`),
    ]),
    ...(agreed ? cost : []),
  ];
  const sections = [
    `# ${inline(d.topic)}`,
    bullets([`**Status:** ${d.status === "superseded" ? "Superseded" : "Accepted"}`, `**Date:** ${d.date}`]),
    `## Context\n\n${bullets(context)}`,
    `## Decision\n\n${bullets(decision)}`,
    ...(options.length > 0 ? [`## Options considered\n\n${options.join("\n")}`] : []),
    `## Consequences\n\n${consequences.length > 0 ? bullets(consequences) : "None recorded."}`,
  ];
  return `${sections.join("\n\n")}\n`;
}
