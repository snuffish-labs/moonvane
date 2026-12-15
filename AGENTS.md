# Working on Klådler

Klådler is built mostly by Claude agents, one plan step at a time. These rules exist so the result stays small,
tested and on-design. Read them before you change anything, and read [`docs/development.md`](docs/development.md)
for the full life cycle of a change.

## Read first

- [`docs/design/plan.md`](docs/design/plan.md): which step you are on. One PR does one step, or one part of one.
- [`docs/design/README.md`](docs/design/README.md): what each view must do. It wins over the canvas and over code.
- [`DESIGN.md`](DESIGN.md): tokens and components. Read it before any change to how something looks.
- [`docs/architecture.md`](docs/architecture.md): the processes and who owns what.
- [`docs/decisions/`](docs/decisions/): why things are the way they are. Don't undo a decision without a new record.

## Commands

- `npm run check` runs everything CI runs: typecheck, lint (Biome and Knip) and tests. Run it before you push.
- `npm run format` fixes formatting and import order. Never hand-format.
- `VC_HOME=../visual-companion npm test` also runs the tests against vc's real server (CI always does).
- `npm start -- --dir <folder>` runs the app. It needs a built visual-companion checkout next to this one.

## Rules

1. **Do what the step asks, and nothing beside it.** No drive-by refactors, renames or "while I was here" fixes.
   Note them under *Follow-ups* in the PR instead.
2. **Every behaviour change has a test that fails without it.** Test behaviour through the public function or the
   real server, not private details. No snapshot tests of large objects, no tests that only restate the code.
3. **No speculative code.** No options, flags, parameters, extension points or abstractions that nothing uses yet.
   Three similar lines beat a helper with one caller. Knip fails the build on unused files, exports and dependencies.
4. **No placeholders.** No `TODO`, commented-out code, empty `catch`, or a stub that pretends to work. If something
   is left for later, it goes in the PR's *Follow-ups* or in `plan.md`.
5. **Errors are visible.** Don't swallow an error or fall back silently; show it to the user or let it fail loudly.
   No `any`, no `!` non-null assertions in `src/`, no `@ts-ignore` or `biome-ignore` without a reason on the same line.
6. **Comments say why, not what.** One line above the tricky part. Don't narrate the code or the change.
7. **Design comes from `DESIGN.md`.** Role tokens only, no hex or Catppuccin names in rules, no new sizes, radii or
   spacing. If the design needs something new, change `DESIGN.md` (and the canvas) in the same PR and say so.
8. **Every button with a shortcut shows it** as a key chip (`<Kbd>`) as the button's last child, never in the
   label text. Waiting never animates; motion respects reduced motion.
9. **Docs move with the code.** A change to processes, IPC or files updates `docs/architecture.md`; a choice someone
   could reasonably question gets a record in `docs/decisions/`; a finished plan step is ticked in `plan.md`.
10. **Dependencies are a decision.** A new runtime dependency needs a line in the PR saying why Node, Electron or
    the code we have can't do it, and how big it is. Dev tools that format or lint are pinned exactly.
11. **The main process is the only place that imports Electron's main APIs.** Renderers get `contextIsolation`,
    `sandbox` and a typed preload bridge, never Node. Keep logic in pure modules that tests can import.
12. **Look before you report.** After a visible change, screenshot it in Mocha and Latte and look at it. Unit tests
    don't catch wrapping, spacing or inherited text styles.

## Pull requests

Open a draft PR early, fill in the template, and keep it under about 400 changed lines (lockfiles and docs don't
count). CI fails a PR over 1000 lines unless its description has a `Large PR:` line saying why it can't be split.
Squash-merge only; the PR title becomes the commit, so write it as a plain sentence in the imperative
("Add the Spark spinner"), no prefixes.
