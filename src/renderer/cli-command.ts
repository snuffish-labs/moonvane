// The command that takes a conversation to a terminal, for History and a running session's Back to CLI. A module of its
// own so the window's first bundle doesn't pull History in.

/** A word for a POSIX shell: in single quotes, with any single quote closed, escaped and reopened. */
export const shellWord = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;

/** The terminal command that goes on with a Claude Code session in the CLI, in its own folder. */
export const cliCommand = (session: { cwd: string; sessionId: string }) =>
  `cd ${shellWord(session.cwd)} && claude --resume ${session.sessionId}`;
