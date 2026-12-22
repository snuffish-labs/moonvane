# Writing style

How MoonVane's docs, PR descriptions and decision records are written. It writes down how the repository already
reads, so following it should feel like copying the page next to yours. The [docs index](README.md) says where a page
goes; this page says how it reads.

## Voice

- **Plain words, full sentences.** One idea per sentence. Write "use", not "utilise"; "so", not "in order to".
- **Say who does what.** "Main reads `settings.json` at launch", not "`settings.json` is read at launch".
- **State facts, not hopes.** "The window opens once the session is ready", not "should open". If something is
  unknown or untested, say so in so many words: "not yet checked".
- **No em-dashes or arrow chains.** Use a full stop, a comma or a colon. Write "main forks the host, which posts
  `ready`", not "main → host → ready".
- **No filler.** Leave out `simply`, `easily`, `basically`, `note that`, `it is worth noting`, `please`, and `just`
  where it only softens ("just run it"). `npm run lint:docs` catches all but `just`, and em-dashes too; words in
  backticks or code blocks are left alone.
- **Name people and dates when a choice was theirs.** "Snuffish picked Mocka on 2026-12-15." Dates are always
  `YYYY-MM-DD`.

## Words

- **Use the [glossary](glossary.md).** One thing has one name in docs, UI text, code and tests. If a page needs a
  new word, add it to the glossary in the same PR.
- **Name the code a fact comes from.** Put the file or symbol in backticks beside the fact (`src/shared/settings.ts`,
  `changeOf`), so a reader and a check can find it.
- **Keys** are written as the app shows them: ⌘K, ⇧⌘P, ⌥⌘J. Write the Mac key; a Linux-only key gets its own
  mention.
- **UI labels** keep their exact text and case: Needs you, Send to Claude, Settings › Accounts. Use › between levels.

## Shape

- **Headings** are in sentence case and say what the section holds: "Why main is a tab", not "Background".
- **Lines** wrap at 120 characters in new pages. Tables and links that can't wrap may run longer. `DESIGN.md` and the
  design base keep one paragraph per line, so lint doesn't check line length.
- **Lists** are for things a reader scans or follows in order. Steps a reader must do in order are numbered; the
  rest are bullets. A bullet that starts with a bold phrase ends that phrase with a full stop.
- **Tables** hold short facts, one per cell. When a cell needs more than a sentence or two, the detail gets its own
  section and the cell links to it.
- **Code blocks** name their language (`sh`, `ts`, `json`) and hold commands that work as written, from the
  repository root unless the text says otherwise.
- **Diagrams** are Mermaid in the Markdown, so GitHub renders them and a diff shows what changed.
- **Links** are relative within the repository and point at the page, or the heading (`architecture.md#pieces`),
  that answers the question.

## Kinds of page

Each page is one kind (the [index](README.md#by-kind) lists them). Each kind reads differently:

- **Tutorial.** Takes a newcomer from nothing to something that works, in numbered steps, with what they should see
  after each one. No choices and no detours.
- **How-to.** One task, for someone who knows what they want. Starts with what you need, then numbered steps in the
  imperative ("Run `npm run compare`").
- **Reference.** Describes, never instructs. Tables and short entries in a fixed order, kept in step with the code
  they describe.
- **Explanation.** Says why: the trade-off, what was tried, what it rules out. Links to decisions rather than
  repeating them.
- **Decision record.** Status, date, then Context, Decision and Consequences, as in [0001](decisions/0001-development-foundation.md).
  Never edited to say something else; a new record supersedes it.
