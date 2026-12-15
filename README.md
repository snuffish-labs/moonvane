# Klådler

A standalone desktop app around [Visual Companion](https://github.com/snuffish/visual-companion) (`vc`):
vc's app in its own window, with its approval and question cards as notifications you can answer while the
window is hidden or minimised. See [docs/architecture.md](docs/architecture.md).

## Run it

Klådler starts vc from a visual-companion checkout next to this one (or `VC_HOME`), which must be built:

```sh
git clone https://github.com/snuffish/visual-companion ../visual-companion
npm --prefix ../visual-companion ci && npm --prefix ../visual-companion run build
npm ci
npm start -- --dir ~/Projects/my-app          # arguments after a second -- go to vc
npm start -- --dir ~/Projects/my-app -- --continue
```

Without `--dir` (or `KLADLER_DIR`) it asks for a folder. vc needs its token file as usual (`vc doctor`).

## Develop

```sh
npm run typecheck
npm test                                       # VC_HOME=../visual-companion also runs the real-server tests
```
