# ![MoonVane: a desktop home for your Claude Code sessions. The Crescent Vane, a crescent moon cradling a directional vane inside a moonlight orbit, in a band of small stars; under the name, the Working, Needs you and Done marks](assets/readme/banner.png#gh-dark-mode-only)![MoonVane: a desktop home for your Claude Code sessions. The Crescent Vane, a crescent moon cradling a directional vane inside a moonlight orbit, in a band of small stars; under the name, the Working, Needs you and Done marks](assets/readme/banner-latte.png#gh-light-mode-only)

MoonVane is a desktop app for running many Claude Code sessions at once. Each session works in a folder of its own,
and everything that waits on you, from every session, lands in one queue that you answer from the keyboard. You read
what Claude changed in a review page like a pull request's, and you review your team's pull requests on Azure DevOps
and GitHub in the same window, with Claude's help.

It uses the Claude Code you already have, signed in to your subscription. MoonVane adds what a terminal can't give
you: many sessions in view at once, one place to answer them all, and a diff to review before you accept a change.

![MoonVane, from a task to the team's sprint: a session started beside three others, a surface where Claude draws two places for a switch and one is picked, a question and an approval from other sessions answered in Needs you, the result and its diff in the Review tab, a teammate's pull request with Claude's walkthrough and a likely bug, then the sprint board](assets/readme/demo.webp#gh-dark-mode-only)![MoonVane, from a task to the team's sprint: a session started beside three others, a surface where Claude draws two places for a switch and one is picked, a question and an approval from other sessions answered in Needs you, the result and its diff in the Review tab, a teammate's pull request with Claude's walkthrough and a likely bug, then the sprint board](assets/readme/demo-latte.webp#gh-light-mode-only)

## What it does

- **Many sessions, one window.** Start a session from home with a task and a folder. Sessions run in a shared host
  process apart from the window, keep working while you look at another, and come back where they were after a restart.
- **Needs you.** Questions, approvals and screens from every session wait in one queue (⌘0). Answer with a number
  key, take an answer back with U within a few seconds, and jump to the next with ⌘J. With the window hidden, the
  Dock badge, the menu-bar ring and, in a packaged build, a notification tell you something waits.
- **Review Claude's changes.** Each session has a Review tab: this turn, since your last review, the whole session or
  the branch against `main`. Mark files viewed, comment on a line, and send the comments back to Claude as one message.
- **DSL surfaces.** Claude renders native interactive surfaces beside the chat through the AG-UI surface DSL:
  decision cards, live dashboards, reviews and annotated mockups styled with MoonVane's own tokens, with no iframes.
- **Other apps on your computer.** Claude opens, clicks and types in an app you allowed, such as one you built and want tested.
  You watch beside the chat, and one key stops it.
- **Plans as phases.** Run a plan file one phase per session. Each phase ends with a handoff you can read and edit,
  and the next phase starts fresh from it instead of from a compacted context.
- **A coordinator.** Hand it a piece of work and it proposes sessions, each in a worktree of its own. It watches the ones
  you start, settles only what you already said, and works out an order to push their work in. The push is yours.
- **Cloud sessions.** Send a task to claude.ai from home and close the lid. The session's row says what it pushed, when
  it asks you and when it is done, from what GitHub or Azure DevOps shows. Review its branch here, or bring it home to a
  worktree and go on with it in a local session.
- **Teammates' pull requests.** Sign in to Azure DevOps or GitHub, and one list has the pull requests that wait on you.
  Claude reads each one first: a summary, chapters, the order to read the files in and suggested comments. Only you
  post.
- **Your own pull requests.** Work through reviewers' comments one by one. Claude suggests a next step for each, a fix
  runs in a session on the branch, and nothing is pushed or posted until you say so.
- **Keyboard first.** ⌘K finds any session, card, command or setting. Vim-style keys, hints and a command line are on
  by default, and every key is listed under `?`.

## Get started

You need macOS on Apple silicon or Linux on x64, git, and [Claude Code](https://docs.anthropic.com/en/docs/claude-code) with a
Claude subscription. There is no Windows build.

1. Download MoonVane from the [newest release](https://github.com/snuffish-labs/moonvane/releases/latest): the `mac.zip` for a
   Mac, the `.AppImage` for Linux. There is a new one most Wednesdays.
2. Open it. Your system stops a downloaded app the first time:
   [The first start](docs/guide/get-a-newer-build.md#the-first-start) says what to press.
3. Follow the welcome, which signs you in to Claude, and to GitHub and Azure DevOps if you use them.
4. Type a task on home, press **Choose folder…** (⌘O), and press **Send** (↵).

[Getting started](docs/guide/getting-started.md) walks through a whole session in about ten minutes: a question
answered, a file changed and the change reviewed.

You can also drop a folder onto the window (at any time, even with sessions open), onto the macOS Dock icon, or pick a
recent folder from the Dock menu's **New session in** submenu.

MoonVane says at the foot of the sidebar when there is a newer release:
[Get a newer build](docs/guide/get-a-newer-build.md).

## Run it from its code

To work on MoonVane, or to have what was merged since the last release, start it from a clone. You need Node 22 (the version
in `.nvmrc`), and on Linux also Python 3 and a C++ compiler.

```sh
npm ci
npm start
```

`npm start` builds MoonVane and its workspace packages before it opens the window, so it never runs an old build. To
open on a project, pass its folder; arguments after a second `--` go to each session host:

```sh
npm start -- --dir ~/Projects/my-app
npm start -- --dir ~/Projects/my-app -- --continue
```

To open a folder from any terminal, link the `moonvane` command (`npm link`) after `npm run build` and run it with a
folder path:

```sh
moonvane .
moonvane ~/Projects/my-app -- --continue
```

To build the app itself, on the system it is for:

```sh
npm run package -- --mac   # or --linux; builds, runs npm run core:deps and writes to release/
```

Every push to `main` builds both too. They are in the artifacts of its **Package** run for 14 days, for someone signed in to
GitHub. A build reads the same token file as `npm start`.

## Documentation

| To | Read |
| --- | --- |
| Learn MoonVane from scratch | [Getting started](docs/guide/getting-started.md) |
| Read the guide with a search and pictures | [The docs site](https://snuffish-labs.github.io/moonvane/) |
| See what MoonVane can do | [Take the Tour](docs/guide/take-the-tour.md): press F1 in the app |
| Do one task, such as review a pull request or run a plan | [The how-to guides](docs/README.md#by-kind) |
| Look up a key, a setting or a file MoonVane keeps | [Keyboard shortcuts](docs/reference/keys.md), [settings](docs/reference/settings.md), [profile folder](docs/reference/profile.md) |
| Understand how the app is put together | [Architecture](docs/architecture.md) and the [decision records](docs/decisions/README.md) |
| Change MoonVane | [AGENTS.md](AGENTS.md), then [Development](docs/development.md) |

Every page is listed in the [docs index](docs/README.md).

## Develop

MoonVane is an Electron app in TypeScript and React, in one npm workspace with the surface DSL
([`packages/dsl`](packages/dsl)), the session core ([`packages/core`](packages/core)), what is true of any
pull request ([`packages/pulls`](packages/pulls)), the Azure DevOps sync
([`packages/azure-devops`](packages/azure-devops)) and the GitHub sync ([`packages/github`](packages/github)).

```sh
npm run check    # typecheck, lint (Biome, Knip), docs and tests
npm run format   # fix formatting and import order
npm run demo     # make the demo loop above again (needs ffmpeg)
```

Claude agents build most of MoonVane, one step of the [build plan](docs/design/plan.md) per pull request. The rules
every change follows are in [AGENTS.md](AGENTS.md); how a change gets to `main`, and what CI checks, is in
[Development](docs/development.md).
