import { Tabs as CoreTabs } from "@kladler/core/tabs";
import type { ServerMsg } from "../../shared/protocol.js";

/** The open browser tabs. When the last one goes, `onLost` runs after a grace period unless a tab comes back. */
export class Tabs extends CoreTabs<ServerMsg> {}
