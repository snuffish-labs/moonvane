# ![Klådler: a desktop home for your Claude Code sessions. The Spark, a soft four-point star with its moon, in a band of small stars; under the name, the Working, Needs you and Done marks](assets/readme/banner.png#gh-dark-mode-only)![Klådler: a desktop home for your Claude Code sessions. The Spark, a soft four-point star with its moon, in a band of small stars; under the name, the Working, Needs you and Done marks](assets/readme/banner-latte.png#gh-light-mode-only)

A desktop app for working with Claude Code. Klådler runs each session in a process of its own and owns the chat,
the Needs you queue and the window around them ([decision 0002](docs/decisions/0002-kladler-orchestrates.md)).
Visual Companion (`vc`, in [`packages/vc`](packages/vc)) is a feature of a session: screens, compare, Live and
decisions beside the chat. Cards that wait on you reach you as notifications while the window is hidden or minimised.
See [docs/architecture.md](docs/architecture.md), and [docs/README.md](docs/README.md) for every other page.

## How it works

You describe a task and pick a folder. The session works in the chat, a question it asks waits in Needs you until you
answer it with a key, and the Review tab shows what Claude changed. `npm run demo` makes this loop again from the build.

![Klådler, one session from start to finish: a task typed on home and started, Claude reading files, a question in Needs you answered with 2, the edits and tests, then the diff in the Review tab](assets/readme/demo.webp#gh-dark-mode-only)![Klådler, one session from start to finish: a task typed on home and started, Claude reading files, a question in Needs you answered with 2, the edits and tests, then the diff in the Review tab](assets/readme/demo-latte.webp#gh-light-mode-only)

## Run it

New here? [Getting started](docs/guide/getting-started.md) walks you from a fresh clone to a reviewed change.

Klådler starts vc from `packages/vc` (or `VC_HOME`). `npm start` builds both first, so a pull is never run against an old vc:

```sh
npm ci                                        # Klådler and vc: one npm workspace
npm start -- --dir ~/Projects/<your-project>  # arguments after a second -- go to vc
npm start -- --dir ~/Projects/<your-project> -- --continue
```

A relative `--dir` is taken from the folder you ran `npm start` in, and the folder must exist. Without `--dir` (or `KLADLER_DIR`) it asks for a folder. vc needs its token file as usual (see `packages/vc/README.md`).

## Install a build

Every push to `main` builds an ad-hoc signed macOS app and a Linux AppImage (the **Package** workflow; download
them from the run's artifacts). To build one yourself, on the machine it is for:

```sh
npm ci
npm run vc:build && npm run vc:deps   # vc's production dependencies, staged in vc-deps/
npm run package -- --mac             # or --linux; the build lands in release/
```

macOS warns on the first open of an ad-hoc signed app: right-click it and choose Open. The token file is the same
as for `npm start`.

## Develop

```sh
npm run check                                  # typecheck, lint (Biome, Knip) and tests, Klådler's and vc's
npm run format                                 # fix formatting and import order
npm run demo                                   # remake the README's demo loop (needs ffmpeg)
```

How a change gets from the plan to `main`, the definition of done and what CI checks are in
[docs/development.md](docs/development.md). Rules for agents are in [AGENTS.md](AGENTS.md).
