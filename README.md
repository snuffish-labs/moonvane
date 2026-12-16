# Klådler

A standalone desktop app around Visual Companion (`vc`, in [`packages/vc`](packages/vc)):
vc's app in its own window, with its approval and question cards as notifications you can answer while the
window is hidden or minimised. See [docs/architecture.md](docs/architecture.md).

## Run it

Klådler starts vc from `packages/vc` (or `VC_HOME`), which must be built:

```sh
npm ci                                        # Klådler and vc: one npm workspace
npm run vc:build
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
```

How a change gets from the plan to `main`, the definition of done and what CI checks are in
[docs/development.md](docs/development.md). Rules for agents are in [AGENTS.md](AGENTS.md).
