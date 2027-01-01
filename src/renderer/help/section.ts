// The guide's own text (issue 2833), cut to the section a help box shows, and where its links go.

import { slug } from "../../shared/doc-slug.js";

const SITE = "https://snuffish-labs.github.io/moonvane/";
const REPOSITORY = "https://github.com/snuffish-labs/moonvane/blob/main/docs/";

/** The pages that parts link to, each read when a box first shows a section of it. */
const PAGES = import.meta.glob<string>(
  [
    "../../../docs/guide/answer-from-needs-you.md",
    "../../../docs/guide/find-anything.md",
    "../../../docs/guide/keep-surface-templates.md",
    "../../../docs/guide/let-claude-use-another-app.md",
    "../../../docs/guide/review-a-teammates-pr.md",
    "../../../docs/guide/review-changes.md",
    "../../../docs/guide/run-a-plan-as-phases.md",
    "../../../docs/guide/see-what-moonvane-uses.md",
    "../../../docs/guide/see-your-work-in-azure-devops.md",
    "../../../docs/guide/start-a-session.md",
    "../../../docs/guide/watch-your-app-beside-a-session.md",
    "../../../docs/guide/watch-your-pipelines.md",
    "../../../docs/guide/work-through-comments-on-your-pr.md",
    "../../../docs/guide/work-with-a-coordinator.md",
  ],
  {
    query: "?raw",
    import: "default",
  },
);

export function readPage(page: string): Promise<string> {
  const read = PAGES[`../../../docs/${page}.md`];
  if (!read) throw new Error(`docs/${page}.md isn't in the app; add it to PAGES in src/renderer/help/section.ts`);
  return read();
}

/**
 * The text under a `##` heading, or before the first one without the page's title. Pictures and diagrams stay on the
 * site, and so does the line that leads up to a diagram.
 */
export function sectionOf(markdown: string, heading: string | null): string {
  const [start = "", ...sections] = markdown.split(/^## /m);
  const text = heading === null ? start : sections.find((s) => s.startsWith(`${heading}\n`));
  if (text === undefined) throw new Error(`The guide has no section "${heading}"`);
  return text
    .slice(text.indexOf("\n") + 1)
    .replace(/^!\[.*\]\(.*\)\n/gm, "")
    .replace(/(?:^[^\n]+:\n\n)?^```mermaid\n[\s\S]*?^```\n/gm, "")
    .trim();
}

/** A part's section on the docs site. */
export const siteUrl = ({ page, heading }: { page: string; heading: string | null }) =>
  `${SITE}${page}.html${heading === null ? "" : `#${slug(heading)}`}`;

/** Where a link in `page` goes: to the page on the site, or to GitHub for what the site leaves out. */
export function linkFrom(page: string, href: string): string {
  const at = new URL(href, `${SITE}${page}.html`);
  if (at.origin !== new URL(SITE).origin) return href;
  const path = at.pathname.slice(new URL(SITE).pathname.length);
  return /^(guide|reference)\//.test(path)
    ? `${SITE}${path.replace(/\.md$/, ".html")}${at.hash}`
    : `${REPOSITORY}${path}${at.hash}`;
}
