# 2876. Help shows when you ask, from the guide's own text

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

The guide is a website now ([decision 2837](2837-a-docs-site-from-the-same-markdown.md)), but someone who is stuck in a
view had to find the right page themselves. Snuffish asked that the app's parts link to their section of the docs
([#2833](https://github.com/snuffish-labs/moonvane/issues/2833)), and on 2026-12-31 picked *Help when you ask* from three
drawn mixes. The others kept a ? on every part at all times, or numbered the parts beside a panel.

## Decision

1. **Help is a mode.** ⇧F1 puts a ? on every part of the view, and until then the view only names the key at its foot.
   F1 stays the Tour's.
2. **The box has two sentences of its own.** They stand in one list with the section each part links to
   (`src/renderer/help/parts.ts`), and name keys as they are bound.
3. **Read more shows the guide's Markdown, built into the app.** It is the text of the version you run, and needs no
   network. Pictures and diagrams stay on the site.
4. **The docs site's build checks the list.** It runs on every pull request, also one that only changes prose, where the
   tests are left out. So a renamed heading fails there instead of breaking a link.
5. **A view without help doesn't answer ⇧F1.** Its foot doesn't name the key either.
6. **A chat has the key in the status bar.** It has no keys footer, and a question or an approval can take the message
   box's place. Snuffish picked it over the message box and the title bar on 2026-12-31.

## Consequences

- A page of the guide that parts link to is now part of the app's build: changing it changes what the app says.
- The site follows `main`, so G can open a newer text than Read more has.
- The guide writes keys as they are at first. Only the box's own sentences follow a changed key.
