// One git process for the readers that ask the same of a folder at the same moment: starting one holds up the process
// that starts it, and with it everything between the window and Claude Code.

/**
 * `read`, shared by those who ask it of one folder together. Each gets a read that began after they asked, so it holds
 * whatever had changed by then: one already under way is never joined, only waited for, and all who ask meanwhile share
 * the one after it.
 */
export function sharedRead<T>(read: (cwd: string) => Promise<T>): (cwd: string) => Promise<T> {
  const next = new Map<string, Promise<T>>();
  const underWay = new Map<string, Promise<void>>();
  return (cwd) => {
    const asked = next.get(cwd);
    if (asked !== undefined) return asked;
    // Without one under way, it begins once all that runs now has asked.
    const before = underWay.get(cwd) ?? new Promise<void>((resolve) => setImmediate(resolve));
    const mine = before.then(() => {
      next.delete(cwd);
      underWay.set(cwd, over);
      return read(cwd);
    });
    const ended = () => {
      if (underWay.get(cwd) === over) underWay.delete(cwd);
    };
    const over: Promise<void> = mine.then(ended, ended);
    next.set(cwd, mine);
    return mine;
  };
}
