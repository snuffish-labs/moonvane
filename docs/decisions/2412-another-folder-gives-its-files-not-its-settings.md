# 2412. Another folder gives a session its files, not its settings

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

A session can work in more folders than the one it starts in ([#2375](https://github.com/snuffish-labs/moonvane/issues/2375)).
You tick them before it starts or while it runs. The pick said that a folder's own settings, hooks and servers need your
trust, as they do in the folder a session starts in.

Claude Code has two ways to take another folder. We tried both on the version MoonVane runs, 2.1.358:

- The option `additionalDirectories` (`--add-dir`), at the start only. It also loads the folder's skills, commands, agents and
  enabled plugins once the first folder is trusted, and can't be taken back while the session runs.
- `permissions.additionalDirectories` in the flag settings, at any time. Claude can read and edit there at once and is
  told so, it can be taken back, and nothing of the folder is loaded.

[Claude Code's own documentation](https://code.claude.com/docs/en/permissions) says that another folder grants access to
files, not configuration, with the first way's skills and plugins as exceptions.

## Decision

A session gets its other folders through the flag settings, both at its start and later. So Claude reads and changes files
there under the mode and rules of the session, and loads none of that folder's settings, hooks, servers, skills or
CLAUDE.md. Nothing of the folder runs, so MoonVane asks for no trust when you tick it.

Main takes only folders it handed to the page: picked, dropped, or worked in before. It refuses a folder with a teammate's pull
request, since Claude could write there ([decision 0050](0050-review-is-a-read-only-session.md)), and any folder for a review or a
coordinator, which gets its own on its page.

## Consequences

- One way for both moments, and the boxes can be unticked.
- A CLAUDE.md in another folder isn't read by itself. Claude can open it as any file, and you can name it with `@`.
- The skills of another folder don't show after `/`, not even of one you trust. To use them, start the session there.
- Accept edits and Auto count in the other folders as in the first. The rules saved for *Always* stay those of the
  repository the session started in.
- The Review tab and links to files cover the folder the session started in alone.
