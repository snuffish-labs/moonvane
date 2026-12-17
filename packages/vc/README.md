# Visual Companion

A feature of Klådler: the stage beside a session's chat. Screens, questions with HTML previews, region comments, forms, ranking and sliders on the right; tool approvals as cards. Picks go back to Claude as tool results. Many tweaks need no Claude turn: see a mixed pick combined, reword marked text in place, try design tokens, phone width and dark theme live, and watch a board Claude updates while it works.

![Visual Companion showing three header options with a recommendation and a slider](docs/images/screen.png)

- [User guide](docs/guide.md): screens, comparing versions, build contracts and decision records, questions, approvals and handing back to the CLI.
- [Skills](docs/skills.md): the `/vc:redesign`, `/vc:explain`, `/vc:triage`, `/vc:suggest`, `/vc:debug`, `/vc:onboard`, `/vc:testgap`, `/vc:postmortem`, `/vc:upgrade`, `/vc:schema`, `/vc:circuit`, `/vc:perf` and `/vc:api` commands, step by step.
- [Writing a vc skill](docs/writing-skills.md): the shared parts and record tools a new `/vc:` skill is built on.
- [Architecture](docs/architecture.md): how vc's session host, its view in Klådler's window and the screen frames fit together, and the security model.

## Run it

vc has no launcher, page or command of its own. Klådler starts vc's session host for each session and shows vc's view in its window, beside its own chat. To build and run it, follow [Get started](../../README.md#get-started) in Klådler's README, or the [Getting started](../../docs/guide/getting-started.md) guide. Started outside Klådler, the host prints that it runs only inside Klådler and exits.

vc runs on your Claude subscription token, saved in `~/.claude/settings.api-key.json` as those pages say. vc reads it from that file, because Claude Code never passes that variable to the commands it runs. vc refuses to start if Claude Code would bill an API key instead.

At Klådler's repository root, arguments after a second `--` go to vc:

```bash
npm start -- --dir ~/Projects/shop                                   # new session (asks before loading the project's settings)
npm start -- --dir ~/Projects/shop -- --fork "$CLAUDE_CODE_SESSION_ID" # continue a session as a copy; Back returns to it
npm start -- --dir ~/Projects/shop -- --continue                       # resume the last vc session of this folder, in place
npm start -- --dir ~/Projects/shop -- --brief "Show me 3 header styles"
```

- **`--fork <id>`** continues a session as a copy and leaves the original's transcript alone.
- **`--continue`** picks up the last vc session of the folder in place: the same session id, its trust answer and its screens. After Back to CLI the terminal may be using the session, so `--continue` forks it instead; add `--force` to resume in place once the terminal is closed.
- **`--brief <text|path>`** is the first message to Claude: text, or a path to a file holding it.
- **`--permission-mode <mode>`** starts in `default`, `acceptEdits`, `plan` or `auto`.
- **`--model <model>`** starts on a model alias (opus, sonnet, haiku) or a model name.
- **`--return-to cli|desktop`** sets where Back hands the session over, in place of the detection below.
- **`--back-to original|copy`**, with `--fork`, sets which session Back hands over. `copy` hands over the copy, and the original is then the older one.

Klådler itself restarts a session with `--resume <id>`, which resumes it in place.

### Back

**Back to CLI** (⇧⌘E) denies anything still waiting, stops the turn and shows the `claude --resume` command for the session it returns to. Klådler's window has no button for it at full width: the key opens its dialog. Below 768 px it is also in the ⋯ menu of vc's phone bar.

After `--fork`, Back returns to the original: it writes `handback.md` (the copy's id, the picks, each build contract's state, Claude's last reply) in the vc session folder, and the hand-over page shows one line naming it.

When the session came from a Claude desktop app session (`CLAUDE_CODE_ENTRYPOINT=claude-desktop`), Back hands over to the Claude app: its dialog asks "Stop here and continue in the Claude app?", and the ⋯ menu item reads **⟲ Back to Claude app**. Once Claude Code has closed, vc opens the original session where it is with `claude://code/continue?session=<CLAUDE_CODE_HOST_SESSION_ID>`. Without that id (vc forked another session, or `--back-to copy`) it opens `claude://resume?session=<id>`, which makes the desktop app import the session as a new one. The hand-over page links it again and keeps the `claude --resume` command as a fallback.

## Where things are in Klådler's window

- **Model, effort and mode.** Klådler's session menu, at the right end of the status bar, switches them mid-session (`default`, `acceptEdits`, `plan` or `auto`; `bypassPermissions` is never offered). The choice carries over to a rewind, a fork, a new session and a resume.
- **Screen tools.** The screen's header holds Comment, Draw, Edit, Tokens and **View**. View holds the layout, width, zoom and Dark controls, and **⇆ Compare**, **● Live**, **⤢ Maximize** and **⇩ Export**.
- **Export.** **⇩ Export** under View downloads the session as one self-contained HTML file to share: every screen with your picks marked, and what you sent on each (see the [guide](docs/guide.md#exporting-a-session)).
- **Subagents.** While Claude's subagents run, Klådler's bar above the message box shows them; click it, or press ⇧⌘A, to open a panel with each subagent's tool calls, notes and result (see the [guide](docs/guide.md#subagents)).

## Compare needs Chrome

**Compare** (`compare_screen`) needs Chrome or Chromium on the machine. vc looks at `VC_CHROME`, then `CHROME`, then the usual install paths (macOS `/Applications/Google Chrome.app`, Linux `/usr/bin/google-chrome`, `/usr/bin/chromium`, …). Without one, only that tool fails, with a message naming `VC_CHROME`. It screenshots only `http(s)` URLs on `localhost`, `127.0.0.1` or `[::1]`, never vc's own ports, and asks once per origin before the first shot.

## Files and ports

vc's screen and Live ports bind `127.0.0.1` only. Klådler's window reaches the session itself over a private port from Klådler's main process, never over the network. Screens and mockups are saved under `~/.cache/agent-artifacts/<repo>/.visual-companion/<app-session>/`. Set `VC_ARTIFACT_DIR` to move the artifacts and `VC_CLAUDE` to pick the `claude` binary.

## Develop

```bash
npm run typecheck
npm test            # mocks query(): no network, no token
npm run build
npm run test:e2e    # after this build and the root build: the real host and Klådler's page in headless Chrome (VC_CHROME, else the usual paths)
npm run docs:screenshots   # regenerates docs/images from canned data on Klådler's page; set CHROME to your browser binary, ONLY=mix,draw for some
```

`src/server/` is the session host (the SDK session, the Hub, the screen and Live ports, `agent/prompt.md`), `src/web/` vc's view, which Klådler's renderer mounts with `mountSessionView`, `src/runtime/` the screen runtime that runs inside each screen frame (served from its own port), and `src/shared/` the wire contracts shared between them.
