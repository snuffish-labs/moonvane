// What Electron runs: MoonVane, or its session host, which is a MoonVane without a window (decision 2706).

import { hostSocketOf } from "./sessions/host-command.js";

const socket = hostSocketOf(process.argv);
// Electron isn't ready before this is: what must come before that still does.
if (socket === null) await import("./main.js");
else {
  try {
    await (await import("./sessions/session-host.js")).hostSessions(socket);
  } catch (err) {
    // Electron would stay, and MoonVane would wait for a host that never listens.
    process.stderr.write(`moonvane: the session host can't start: ${err instanceof Error ? err.stack : err}\n`);
    process.exit(1);
  }
}
