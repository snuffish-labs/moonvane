import { cardsOf } from "../../shared/cards.js";
import { Entries } from "../../shared/entries.js";
import type { BridgeData } from "./bridge.js";

/** `data` with all in it that waits on you as main sends it: put in one list by main's own `Entries`. */
export function withEntries(data: BridgeData): BridgeData {
  const entries = new Entries(
    () => undefined,
    (id) => data.sessions.find((s) => s.id === id)?.title ?? id,
    () => ({ comments: true, mentions: true, builds: true }),
  );
  entries.onCards(cardsOf(data.waiting), [], []);
  entries.onDiscussions(data.discussions ?? { state: "signed-out" }, []);
  entries.onBuilds(data.builds ?? { state: "signed-out" });
  entries.onCloud(data.cloud ?? []);
  entries.onSessions(data.sessions);
  entries.onComments(data.comments ?? [], []);
  return { ...data, waiting: [...entries.list] };
}
