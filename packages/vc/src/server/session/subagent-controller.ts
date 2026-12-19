import type { CardBroker } from "@kladler/core";
import { SubagentController as CoreSubagentController } from "@kladler/core/session-runtime";
import type { SubagentInfo } from "../../shared/protocol.js";
import type { HubCore } from "./hub-core.js";

export { NOTE_PINS_CAP, subagentNoteText } from "@kladler/core/session-runtime";

/** The viewer's controls over one subagent: Stop (Query.stopTask) and a note to the main thread. */
export class SubagentController extends CoreSubagentController {
  constructor(hub: HubCore, subagent: (id: string) => SubagentInfo | undefined, cards: CardBroker) {
    super(
      {
        agent: () => hub.agent(),
        submit: (text) => hub.submit(text),
        appendEvent: (event) => hub.opts.files.appendEvent(event),
      },
      subagent,
      cards,
    );
  }
}
