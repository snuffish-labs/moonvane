# 2837. A docs site, built from the same Markdown

- **Status:** Accepted; supersedes item 3 of [0015](0015-docs-structure-and-checks.md)
- **Date:** 2026-12-31

## Context

[0015](0015-docs-structure-and-checks.md) left out a docs site for the time being, since only Snuffish and agents read the
docs. On 2026-12-31 Snuffish asked for a GitHub wiki, because `docs/` had grown to more than 300 files and the guide is hard
to find among them. They picked GitHub Pages instead, and wanted the app to link to its sections.

## Decision

- **The Markdown in `docs/` stays the source.** Agents, tests and the docs check read it, and it changes in the pull request
  that changes the code. The site is built from it and never edited.
- **The site has the guide and the reference.** Decisions, the plan and the design base are for changing MoonVane, and stay
  on GitHub. A link to one of them goes there.
- **A script of our own builds it** (`scripts/docs-site.ts`), with the Markdown parser the app already uses. It writes plain
  HTML with the app's own tokens, so a new colour in the app reaches the site.
- **Headings have the ids that GitHub gives them,** so one link works in both places.
- **CI builds it on every pull request,** so a page the site can't show fails there and not after the merge.

What we didn't pick:

- **A GitHub wiki.** It is a repository of its own without pull requests, so its pages would drift from the code, and
  neither the docs check nor the reference tests would reach them.
- **VitePress or Starlight,** which 0015 named. The picked look, with each picture beside its own section, would have
  replaced most of their theme, and what is left is small.

## Consequences

- New development dependencies: `mdast-util-to-hast` and `hast-util-to-html`, which were installed already for other
  packages, their types, and `mermaid` for the guide's diagrams. A page loads mermaid's 2.7 MB only when it has a diagram.
- A new guide or reference page needs a group in `scripts/docs-site/pages.ts`, or CI fails.
- Raw HTML in those pages fails the build.
- The number of files in `docs/` is what it was. The site is a way to read the ones about using MoonVane without the rest.
