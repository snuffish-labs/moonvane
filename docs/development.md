# Development

How a change gets from an idea to `main`. The short rules for agents are in [`AGENTS.md`](../AGENTS.md); this is
the why and the order.

## The life cycle of a change

1. **Start from the plan.** Work comes from a step in [`design/plan.md`](design/plan.md), or a bug. A new idea goes
   on the redesign canvas and into [`design/README.md`](design/README.md) first, then into the plan. Nothing is built
   that the design base doesn't describe.
2. **Branch from `main`.** One branch and one PR per step, or per part of a step if the step is big.
3. **Open a draft PR early** with the template filled in: which step, what changes, what is left out.
4. **Write the test first where you can.** A bug fix starts with a test that fails. New behaviour comes with tests of
   what the user or the next module sees.
5. **Build the smallest thing that does the step.** See the rules in `AGENTS.md`.
6. **Check it.** `npm run check` locally. For anything visible: a side-by-side of the canvas board and the build in
   Mocha and Latte at 1440×900, filled with the board's own example data so the two can be compared line by line,
   and keyboard-only use of what you added. `npm run build && npm run compare` writes them to
   `dist/screenshots/compare` for the views the main window shows (tests/visual/compare.visual.test.ts) and for the
   session view (vc's e2e `compare-session`, on vc's real server; it needs `npm run vc:build` too); add your view's board
   there when it can. Every difference you see is either fixed or listed under *Follow-ups*.
7. **Review it.** Run `/code-review` on the diff and fix what it finds. For UI, also `/design-review` on the
   side-by-side, against the board and `DESIGN.md`. Say in the PR what each found and what you changed.
8. **Mark it ready and turn on auto-merge.** GitHub squash-merges it once the `check` job is green; nothing merges
   red, since `main` is protected. The agent keeps it mergeable (merges `main` in, fixes conflicts and failures).
   Snuffish merges by hand only the exceptions in `AGENTS.md`: repository settings (CI permissions and secrets
   included) or a decision not made yet.

## Definition of done

A PR is done when all of these hold. The PR template repeats them as a checklist.

- It does one plan step (or one named part of it), and the PR says which.
- `npm run check` passes and CI is green.
- Every behaviour change has a test that fails without it.
- No `TODO`, commented-out code, unused exports or dependencies (Knip enforces the last two).
- Docs match the code: each page AGENTS.md's *Which page a change updates* names for the change, and `plan.md` ticked.
- For UI: it matches its canvas board, with the mockup-vs-build side-by-side in Mocha and Latte attached and each
  remaining difference under *Follow-ups*; role tokens only, keys shown as key chips, reduced motion handled,
  contrast pairs pass (the contrast test from plan step 1), and `/design-review` run on the side-by-side.
- Anything left undone is listed under *Follow-ups*, not hidden in the code.

## What CI checks

| Gate | Tool | Fails on |
| --- | --- | --- |
| Types | `tsc` with `strict` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`, `noImplicitReturns`, `verbatimModuleSyntax` | Any type error |
| Lint and format | [Biome](https://biomejs.dev) (`biome.json`) | Formatting drift, `any`, `!` in `src/`, floating promises, `console.log`, focused or skipped tests, unused imports, high cognitive complexity |
| Dead code | [Knip](https://knip.dev) (`knip.json`) | Unused files, exports and dependencies |
| Docs | `npm run lint:docs`: [markdownlint](https://github.com/DavidAnson/markdownlint-cli2) (`.markdownlint-cli2.jsonc`) and `scripts/check-docs.ts`, in its own job on every pull request, prose-only ones too | Markdown that breaks the [style](style.md) rules, a relative link or `#heading` that doesn't exist, an `npm run` script no `package.json` defines, a page under `docs/` its folder's `README.md` doesn't link, an em-dash or a filler word the style guide rules out |
| Tests | Vitest: Klådler's (with vc's real server) and vc's unit and end-to-end tests in `packages/vc` | Any failing test |
| Build | `tsc -p tsconfig.build.json` | Any build error |
| App launch | `npm run test:smoke` under xvfb: Playwright starts the built Electron app with vc, and times how long a relaunch takes to show the window and to bring its sessions back (`Startup:` in the log, and `dist/perf/startup.json`); then, with the session back and idle, reads the resident memory of main, the window's renderer and each session's vc host from Electron's `app.getAppMetrics()` (`Memory:`, and `dist/perf/memory.json`) | The window doesn't open on vc's loopback page, the page can reach Node, or a link clicked inside a loopback frame (the Live pane, out of process like a screen) doesn't reach the browser or one the frame opens unasked does |
| Startup budget | `scripts/startup-budget.ts` after the smoke test: the two startup times in `dist/perf/startup.json`, written to the job summary. CI uploads `dist/perf` as the `perf` artifact, so each run keeps its numbers | Either is over its budget in `perf-budgets.json`, set at about 1.5 × the slowest of at least 10 CI runs ([decision 0021](decisions/0021-performance-budgets.md)) |
| Memory budget | `scripts/memory-budget.ts` after the smoke test: main, the window's renderer and the largest session in `dist/perf/memory.json`, written to the job summary | Any is over its budget in `perf-budgets.json`. The first budgets are about 1.5 × the first CI run, until at least 10 CI runs on `main` give the numbers decision 0021 asks for |
| Performance trend | `scripts/perf-trend.ts`, on pushes to `main` only: downloads the `perf` artifacts of `main`'s last 10 finished runs (the Klådler job reads Actions for this) and writes each startup and memory number, its median over those runs and this run's change in per cent to the job summary | Nothing: a trend only reports ([decision 0021](decisions/0021-performance-budgets.md)), and the step can't fail the job |
| Bundle budget | `scripts/bundle-budget.ts` after `npm run build` (run it locally with `node --experimental-strip-types scripts/bundle-budget.ts`): the renderer's total JS and its largest chunk in `dist/renderer/assets`, written to the job summary | Either is over its budget in `perf-budgets.json` ([decision 0021](decisions/0021-performance-budgets.md)) |
| Visual and accessibility | `npm run test:visual`: Playwright opens the built component gallery at 1440×900 with reduced motion, saves a screenshot of the Mocha and the Latte half to `dist/screenshots` (uploaded as the `screenshots` artifact), and runs axe-core over the page | A serious or critical axe issue in either mode |
| Dependencies | `npm audit --omit=dev` | A high-severity advisory in what Klådler ships (critical for `packages/vc`, until the `@a2ui/web_core` zod 3 advisory has a fix) |
| PR size | `.github/workflows/ci.yml` | More than 1000 changed lines (lockfiles and Markdown excluded) without a `Large PR:` line in the description |

CI runs these as parallel jobs: the docs check, Klådler's checks, vc's unit tests, and vc's end-to-end tests split over three
runners. One job, `check`, gathers their results, and it is the status branch protection requires. A pull request
that only changes prose (`docs/` apart from the board renders, and Markdown at the root or a package's root) skips the
builds and tests (`scripts/ci-scope.ts`); `check` still reports. Anything else, the workflow included, runs them all,
because Klådler's page, vc and core build and test each other. A push to `main` always runs everything. A newer push
to a pull request cancels its older run; runs on `main` are never cancelled, so every merge is checked.
Branch protection also requires a pull request to be up to date with `main` before it merges, so two pull requests
that pass on their own can't break `main` together. When one falls behind, auto-merge waits: merge `main` in (or
`gh api -X PUT repos/snuffish/kladler/pulls/<n>/update-branch`) and its CI runs again.

The Package workflow (`.github/workflows/package.yml`) builds the macOS app and the Linux AppImage for every push to
`main`, and for a pull request that touches the packaging. A newer push to a pull request cancels its older run; runs
on `main` are never cancelled, so a broken package shows within one merge. Package isn't a required check. Its macOS
job sometimes ends as cancelled after about 15 minutes with no step run, and the annotation "The job was not acquired
by Runner of type hosted even after multiple attempts": GitHub had no macOS arm64 runner free. Nothing in the job
causes it; re-run the failed job.

The user guide's pictures come from the build: `npm run docs:screenshots` builds the window, takes `npm run compare`'s
shots with each board's example data, and copies them into `docs/guide/images`: Mocha as `<view>.png`, which GitHub
shows in dark mode, and Latte as `<view>-latte.png` for light mode (the `#gh-dark-mode-only` and `#gh-light-mode-only`
ends of the image links). Run it after a change to
home, Needs you, the New session sheet or Review, and commit the pictures with the change.

The README's demo loop comes from the build too: `npm run demo` builds the window, plays one session from home to
Review with the same stub bridge and example data, and encodes the frames with ffmpeg (it must be on your `PATH`) into
`assets/readme/demo.webp` (Mocha) and `assets/readme/demo-latte.webp` (Latte), lossless animated WebP at 1200 wide.
Its frames stay in `dist/demo` to look at. Run it after a change that shows in the loop, and commit the two files.

`assets/readme/social-preview.png` (1280×640, Mocha) is the card GitHub shows when the repository's link is pasted in
chat or a post. GitHub doesn't read it from the repository: after changing it, upload it again in the repository's
Settings › General › Social preview.

When the docs check is wrong about a line, skip it on purpose and say why. For a markdownlint rule, put
`<!-- markdownlint-disable-next-line MD033 -- why -->` on the line above, naming the one rule. The link and script
check reads no comments: it ignores anything in backticks or a code block, so write a path or command that is meant
not to exist (a file in another project, a script in a fixture) as code, and fix every other one.

Visual and accessibility gates grow with the UI they check: the contrast test from plan step 1, and screenshots and
axe over the component gallery from step 2c. Klådler's own views join that check as the renderer brings them (step
2b). CI produces the build's screenshots; matching them to the board is the PR author's job (rule 13 in `AGENTS.md`),
checked by `/design-review`. On 2026-12-16 Snuffish found the window far from the mockups because that comparison was
left to "a person" and nobody made it. The board renders now live in `docs/design/boards`, and `npm run compare`
(part of `npm run test:visual`, so CI uploads the pairs in the `screenshots` artifact with each PR) shoots the main
window with each board's example data beside its render.

## Agent hooks

`.claude/settings.json` gives every Claude Code session in this repo two hooks: after each edit, Biome formats the
file (`scripts/hooks/format-edited.mjs`); before a turn ends with changes outside `packages/vc`, typecheck and lint
must pass (`scripts/hooks/check-before-stop.mjs`), or the output goes back to the agent. Tests stay with
`npm run check`, since they take longer.

## Commits and branches

- Squash-merge only, so `main` has one commit per PR. The PR title is that commit's subject: a plain imperative
  sentence ("Bounce the Dock when a card opens unseen"), no `feat:` prefixes. The body says why.
- A PR closes only the issue it finishes: `Fixes #N` once, on its own line under *Plan step*, and Fixes, Closes or
  Resolves nowhere else in its title, description or commits, since GitHub closes every issue they name. An earlier
  part of a multi-part step writes `Part of #N`.
- Agent branches are named by the session (`claude/…`); a person's branches by topic.
- No force-pushes to `main`. Merged branches are deleted.

## Dependencies

- Prefer Node, Electron and what is already here. A new runtime dependency is named and justified in the PR.
- Dependabot opens grouped updates once a week for npm and GitHub Actions. Electron majors and TypeScript majors are
  reviewed by hand, since they can change behaviour beyond what the tests see.
- Biome and Knip are pinned exactly, so a formatter update never shows up as noise in a feature PR.

## Decisions

Engineering choices go in [`decisions/`](decisions/) as short numbered records, in the same format Visual
Companion writes when a screen is approved, so both kinds sit together. Design choices for views stay in the log
at the bottom of [`design/README.md`](design/README.md). A record is never edited to say something else; a new one
supersedes it.
