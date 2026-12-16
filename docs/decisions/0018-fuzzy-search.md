# 0018. Search boxes match fuzzily, by runs and word starts

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

Snuffish typed `startsess` in the [palette](../design/README.md) on 2026-12-16 and got "Nothing matches"
([#319](https://github.com/snuffish/kladler/issues/319)). The window's search boxes each looked for the typed text as
it stands: the palette word by word, the others as one string. Snuffish asked for fuzzy matching there and in the
other searches where it helps. Three choices in it could reasonably go another way.

## Decision

- **Letters match in order, each next to the one before it or at the start of a word** (after a space, punctuation
  or a camelCase hump). `startsess`, `stse` and `new` find Start a session; `dot` doesn't find "keyboard shortcuts".
  Fully scattered matching, where any letter anywhere counts, would also find that, and a short query would match
  most of a long list.
- **Results that have no order of their own rank best first**: runs score most, then word starts, then the start of
  the text, and a label beats a detail line. The palette also orders its groups by their best match, so ↵ runs the
  best one. The shortcuts sheet ranks rows inside each scope. History, Settings and Review's file list keep their own
  order and only filter.
- **A small scorer of our own** (`src/renderer/fuzzy.ts`), not a library: about 70 lines, and the libraries
  (fzf-for-js, fuse.js) add matching we would then have to turn off.

## Consequences

- Searches find more than before, so a few items show that didn't: "cart" also finds "Go to the next card that waits",
  ranked below the record named Cart.
- A palette item can carry words that find it without showing them; Start a session has "new session".
- The `:` command line's completions and the composer's `/` commands still match as before.
