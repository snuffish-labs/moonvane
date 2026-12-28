// The first message of a session from a work item (plan DO10). Apart from context.ts, which home loads only for an item.

import { type CopiedFrom, copiedFrom } from "../../../shared/copied.js";

/** A part of the context as home lists it, with what the message says of it. */
export type ContextPart = {
  kind: "item" | "parent" | "discussion" | "branch" | "pull" | "cause" | "log";
  name: string;
  detail: string;
  text: string;
  /** What kind of item it is, for its icon. */
  type?: string;
};

/** How a picture's place in a part's text begins. */
export const PICTURE = "[picture";

/** Text that can't end the mark it stands in, or begin another. */
const inMark = (text: string) => text.replace(/<(?=\/?(?:azure-devops|github))/gi, "&lt;");

/** The first message: your words, then the parts, marked as what others wrote there. */
export function messageWith(words: string, parts: readonly ContextPart[], host: CopiedFrom): string {
  if (parts.length === 0) return words;
  const quoted = parts.map((p) => `## ${p.name}\n\n${inMark(p.text)}`).join("\n\n");
  const mark = host === "GitHub" ? "github" : "azure-devops";
  return `${words}

${copiedFrom(host)}

<${mark}>
${quoted}
</${mark}>`;
}
