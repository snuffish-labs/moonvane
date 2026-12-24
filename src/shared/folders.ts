// The folders a coordinator works in, one per repository (decision 0093). Main and the window both go by these.

/** All of them, the one it runs in first. */
export const foldersOf = ({ cwd, folders = [] }: { cwd: string; folders?: string[] }): string[] => [cwd, ...folders];

/** Which of them `session`, one that `coordinator` started, is for. */
export const startedInOf = (session: { startedIn?: string }, coordinator: { cwd: string }): string =>
  session.startedIn ?? coordinator.cwd;
