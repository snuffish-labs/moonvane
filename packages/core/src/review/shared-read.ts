// One git process for the readers that ask the same of a folder at the same moment: starting one holds up the process
// that starts it, and with it everything between the window and Claude Code.

/**
 * `read`, shared by those who ask it of one folder at the same moment. It begins once all that runs now has asked, so
 * each gets a read that began after they asked and holds whatever had changed by then. One under way is never joined,
 * nor waited for: a point in time that is kept late would have what came after it.
 */
export function sharedRead<T>(read: (cwd: string) => Promise<T>): (cwd: string) => Promise<T> {
  const next = new Map<string, Promise<T>>();
  return (cwd) => {
    const asked = next.get(cwd);
    if (asked !== undefined) return asked;
    const mine = new Promise<void>((resolve) => setImmediate(resolve)).then(() => {
      next.delete(cwd);
      return read(cwd);
    });
    next.set(cwd, mine);
    return mine;
  };
}
