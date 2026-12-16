# Visual Companion

A feature of Klådler: the stage beside a session's chat. Screens, questions with HTML previews, region comments, forms, ranking and sliders on the right; tool approvals as cards. Picks go back to Claude as tool results. Many tweaks need no Claude turn: see a mixed pick combined, reword marked text in place, try design tokens, phone width and dark theme live, and watch a board Claude updates while it works.

![Visual Companion showing three header options with a recommendation and a slider](docs/images/screen.png)

- [User guide](docs/guide.md): screens, comparing versions, build contracts and decision records, questions, approvals and handing back to the CLI.
- [Skills](docs/skills.md): the `/vc:redesign`, `/vc:explain`, `/vc:triage`, `/vc:suggest`, `/vc:debug`, `/vc:onboard`, `/vc:testgap`, `/vc:postmortem`, `/vc:upgrade`, `/vc:schema`, `/vc:circuit`, `/vc:perf` and `/vc:api` commands, step by step.
- [Writing a vc skill](docs/writing-skills.md): the shared parts and record tools a new `/vc:` skill is built on.
- [Architecture](docs/architecture.md): how vc's session host, its view in Klådler's window and the screen frames fit together, and the security model.

## Run it

vc has no launcher, page or command of its own: Klådler starts vc's session host for the folder it opens and shows vc's view in its window, next to its own chat. At the repository root, run `npm run vc:install` once and `npm run vc:build`, then `npm start -- --dir <folder>`. Builds are not committed: `node_modules` and `dist` are git-ignored, so each machine builds its own. Started outside Klådler, the host prints that it runs only inside Klådler and exits.

Auth uses your Claude subscription. Run `claude setup-token` and save the token in `~/.claude/settings.api-key.json` as `{"env": {"CLAUDE_CODE_OAUTH_TOKEN": "…"}}`, mode 0600. vc reads it from there, because Claude Code never passes that variable to the commands it runs. vc refuses to start if Claude Code would bill an API key instead.

Arguments after a second `--` go to vc:

```bash
npm start -- --dir ~/Projects/shop                                   # new session (asks before loading the project's settings)
npm start -- --dir ~/Projects/shop -- --fork "$CLAUDE_CODE_SESSION_ID" # continue a session as a copy; Back returns to it
npm start -- --dir ~/Projects/shop -- --continue                       # resume the last vc session of this folder, in place
npm start -- --dir ~/Projects/shop -- --brief "Show me 3 header styles"
```

`--fork` continues a session as a copy and leaves the original's transcript alone. **⟲ Back** returns to the original: it writes `handback.md` (the copy's id, the picks, each build contract's state, Claude's last reply) in the vc session folder and prints one line naming it. `--back-to copy` hands over the copy instead, and the original is then the older one. `--continue` picks up the last vc session of the folder in place (the same session id, its trust answer and its screens). After **⟲ Back to CLI** the terminal may be using the session, so `--continue` forks it instead; add `--force` to resume in place once the terminal is closed. **⟲ Back to CLI** denies anything still waiting, stops the turn and shows the `claude --resume` command for the session it returns to.

When the session came from a Claude desktop app session (`CLAUDE_CODE_ENTRYPOINT=claude-desktop`), the button reads **⟲ Back to Claude app**: once Claude Code has closed, vc opens the original session where it is with `claude://code/continue?session=<CLAUDE_CODE_HOST_SESSION_ID>`. Without that id (vc forked another session, or `--back-to copy`) it opens `claude://resume?session=<id>`, which makes the desktop app import the session as a new one. The hand-over page links it again and keeps the `claude --resume` command as a fallback. `--return-to cli|desktop` overrides the detection.

The menu in the top bar switches the model, the effort level and the permission mode mid-session (`default`, `acceptEdits`, `plan` or `auto`; `bypassPermissions` is never offered). The choice carries over to a rewind, a fork, a new session and a resume.

While Claude's subagents run, a bar above the message box shows them; **View ›** there or on an Agent line in the chat opens a viewer with each subagent's tool calls, notes and result (see the [guide](docs/guide.md#subagents)).

**⇩ Export** in the top bar downloads the session as one self-contained HTML file to share: every screen with your picks marked, and what you sent on each (see the [guide](docs/guide.md#exporting-a-session)).

**Compare** (`compare_screen`) needs Chrome or Chromium on the machine: vc looks at `VC_CHROME`, then `CHROME`, then the usual install paths (macOS `/Applications/Google Chrome.app`, Linux `/usr/bin/google-chrome`, `/usr/bin/chromium`, …). Without one, only that tool fails, with a message naming `VC_CHROME`. It screenshots only `http(s)` URLs on `localhost`, `127.0.0.1` or `[::1]`, never vc's own ports, and asks once per origin before the first shot.

vc's screen and Live ports bind `127.0.0.1` only; Klådler's window reaches the session itself over a private port from Klådler's main process, never over the network. Screens and mockups are saved under `~/.cache/agent-artifacts/<repo>/.visual-companion/<app-session>/`. Set `VC_ARTIFACT_DIR` to move the artifacts and `VC_CLAUDE` to pick the `claude` binary.

## Develop

```bash
npm run typecheck
npm test            # mocks query(): no network, no token
npm run build
npm run test:e2e    # after this build and the root build: the real host and Klådler's page in headless Chrome (VC_CHROME, else the usual paths)
npm run docs:screenshots   # regenerates docs/images from canned data on Klådler's page; set CHROME to your browser binary, ONLY=mix,draw for some
```

`src/server/` is the session host (the SDK session, the Hub, the screen and Live ports, `agent/prompt.md`), `src/web/` vc's view, which Klådler's renderer mounts with `mountSessionView`, `src/runtime/` the screen runtime that runs inside each screen frame (served from its own port), and `src/shared/` the wire contracts shared between them.
