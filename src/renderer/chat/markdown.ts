// The Markdown the chat reads, as TanStack Markdown parse options. The same rules as vc's shared/markdown/profiles.ts,
// which goes with vc's page in 0d5: `allowHtml` and `urlTransform` are never set, so raw HTML stays escaped text and
// executable link and image URLs are dropped; heading ids are off, so Claude's text can't collide with the app's ids.

import type { MarkdownDocument, ParseOptions } from "@tanstack/markdown";
import { streamingMarkdownExtension } from "@tanstack/markdown/extensions/streaming";
import { parseMarkdown } from "@tanstack/markdown/parser";

/**
 * Claude's text, while it streams and after: each update parses the whole text again, and the streaming extension
 * only drops a half-written trailing block. A leading `---` is a thematic break, not frontmatter.
 */
export const REPLY: Readonly<ParseOptions> = Object.freeze({
  extensions: [streamingMarkdownExtension()],
  frontmatter: false,
  headingIds: false,
});

/** A Markdown file shown in the code preview: a leading `---` block is its frontmatter, kept raw. */
export const FILE: Readonly<ParseOptions> = Object.freeze({ frontmatter: true, headingIds: false });

export function parseFile(source: string): MarkdownDocument {
  return parseMarkdown(source, FILE);
}
