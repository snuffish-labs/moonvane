import { Tabs as CoreTabs, DISCONNECT_GRACE_MS } from "@kladler/core/tabs";
import type { ServerMsg } from "../../shared/protocol.js";

export { DISCONNECT_GRACE_MS };

/** The open browser tabs. When the last one goes, `onLost` runs after a grace period unless a tab comes back. */
export class Tabs extends CoreTabs<ServerMsg> {}
