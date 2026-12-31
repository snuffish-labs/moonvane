// What Electron runs: MoonVane, or its session host, which is a MoonVane without a window (decision NNNN).

import { hostSocketOf } from "./sessions/host-command.js";

const socket = hostSocketOf(process.argv);
// Electron isn't ready before this is: what must come before that still does.
if (socket === null) await import("./main.js");
else await (await import("./sessions/session-host.js")).hostSessions(socket);
