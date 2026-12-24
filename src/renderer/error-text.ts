/** What an error says, for the user: without the words Electron puts before one that came from main. */
export const errorText = (err: unknown) =>
  (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
