import type { Counted } from "../../shared/cards.js";
import type { ShortcutId } from "../../shared/default-keys.js";
import { Button } from "../../ui/components/Button.js";
import { Fresh } from "../../ui/components/Fresh.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { useKeys } from "../bound-keys.js";
import { buildWay, logUrl } from "../parts/FailedBuild.js";
import type { Listed } from "./place.js";

/** What an entry's way out of Needs you is called, and its key where that isn't ↵. */
export function wayOf(item: Listed): { label: string; id?: ShortcutId } {
  if ("asked" in item) return { label: "Answer" };
  if ("plan" in item) return { label: item.plan.state === "handoff" ? "Open handoff" : "Open session" };
  if ("build" in item) return { label: buildWay(item.build), id: "queue.log" };
  if ("cloud" in item) return { label: "Open on claude.ai" };
  if ("mention" in item) return { label: item.mention.pull ? "Open the pull request" : "Open the item" };
  if ("push" in item) return { label: "Open the review" };
  return { label: "comments" in item ? "Open the pull request" : "Show session" };
}

/** Whether an entry has no other answer than going where it stands. */
const answeredThere = (item: Listed) => "asked" in item || "cloud" in item || "plan" in item;

/** What the way to where an entry stands is called on its button. */
function wayName(item: Listed): string {
  if ("sessionId" in item) return item.card.kind === "surface" ? "Open in session" : "Open";
  return wayOf(item).label;
}

/** The way to where the entry stands: a build's is a page in the browser. */
function Way({ item, mac, onOpen }: { item: Listed; mac: boolean; onOpen: () => void }) {
  const chips = useKeys(mac);
  if ("build" in item)
    return (
      <a className="kd-button" data-variant="quiet" href={logUrl(item.build)} target="_blank" rel="noreferrer">
        {wayName(item)} ↗
        <Kbd keys={chips("queue.log")} />
      </a>
    );
  return (
    <Button variant={answeredThere(item) ? "primary" : "quiet"} kbd="↵" onClick={onOpen}>
      {wayName(item)}
    </Button>
  );
}

/**
 * The bar under the open entry, in sight however long the entry is: the way to where it stands at the left, what moves
 * on and what answers it at the right. A card puts its own answers in `slot`.
 */
export function Foot(props: {
  item: Listed;
  mac: boolean;
  onOpen: () => void;
  onNotNow: (item: Extract<Counted, { mention: unknown }>) => void;
  /** Null with nothing to skip to. */
  skip: (() => void) | null;
  slot: (el: HTMLElement | null) => void;
}) {
  const { item, mac, onOpen, onNotNow, skip, slot } = props;
  const chips = useKeys(mac);
  const way = <Way item={item} mac={mac} onOpen={onOpen} />;
  return (
    <footer className="kd-needs-foot">
      {"cloud" in item && <span className="kd-needs-where">You answer on claude.ai.</span>}
      {!answeredThere(item) && way}
      <span className="kd-needs-answers">
        {"mention" in item && (
          <Fresh>
            <Button variant="secondary" kbd={chips("queue.notNow")} onClick={() => onNotNow(item)}>
              Not now
            </Button>
          </Fresh>
        )}
        {skip && (
          <Button variant="secondary" kbd={chips("queue.skip")} onClick={skip}>
            Skip
          </Button>
        )}
        {answeredThere(item) && way}
        <span ref={slot} />
      </span>
    </footer>
  );
}
