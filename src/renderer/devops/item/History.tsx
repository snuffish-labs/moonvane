import type { ItemChange, WorkItemKey, WorkItemPerson } from "@moonvane/azure-devops/protocol";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { useKeys } from "../../bound-keys.js";
import { errorText } from "../../error-text.js";
import { type Did, didOf, stampOf } from "./change-words.js";

/** How many changes show until you ask for older ones. */
const FIRST = 10;

/** The changes read so far, newest first; `before` asks for the older ones, null when these are all. */
type Read = { changes: ItemChange[]; before: number | null };

function useHistory({ organization, id }: WorkItemKey, items: ItemsBridge) {
  const [read, setRead] = useState<Read | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(true);
  const shown = useRef(true);
  const more = useCallback(
    (had: Read | null) => {
      setReading(true);
      setError(null);
      items.history({ organization, id }, had?.before ?? null).then(
        ({ changes, before }) => {
          if (!shown.current) return;
          setRead({ changes: [...(had?.changes ?? []), ...changes], before });
          setReading(false);
        },
        (err: unknown) => {
          if (!shown.current) return;
          setError(errorText(err));
          setReading(false);
        },
      );
    },
    [items, organization, id],
  );
  useEffect(() => {
    shown.current = true;
    more(null);
    return () => {
      shown.current = false;
    };
  }, [more]);
  return { read, error, reading, more: () => more(read) };
}

function Was({ did: { before = [], after = [] } }: { did: Did }) {
  return (
    <>
      {before.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one change never move.
        <del key={i}>{line}</del>
      ))}
      {after.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one change never move.
        <ins key={i}>{line}</ins>
      ))}
    </>
  );
}

function Change(props: { change: ItemChange; now: number; person: (person: WorkItemPerson) => ReactNode }) {
  const { change, now } = props;
  const [first, ...more] = didOf(change);
  return (
    <li>
      <span className="kd-item-mono">{change.at && stampOf(change.at, now)}</span>
      {props.person(change.by)}
      <div>
        <p>
          <b>{change.by.you ? "You" : change.by.name}</b> {first?.says}
        </p>
        {first && <Was did={first} />}
        {more.map((did) => (
          <div key={did.says}>
            <p>and {did.says}</p>
            <Was did={did} />
          </div>
        ))}
      </div>
    </li>
  );
}

/** The way on from what shows: a read that failed again, or older changes when there are any. */
function More(props: { read: Read | null; hidden: number; failed: boolean; onRetry: () => void; onOlder: () => void }) {
  const { read, hidden } = props;
  if (props.failed)
    return (
      <Button variant="quiet" onClick={props.onRetry}>
        Try again
      </Button>
    );
  if (hidden === 0 && !read?.before) return null;
  const counted = hidden > 0 && read?.before === null;
  return (
    <Button variant="quiet" onClick={props.onOlder}>
      {counted ? `Show ${hidden} older ${hidden === 1 ? "change" : "changes"}` : "Show older changes"}
    </Button>
  );
}

/** Who changed what in the item, newest first (board item-history). `keyed`: the page answers to H. */
export function History(props: {
  item: WorkItemKey;
  items: ItemsBridge;
  now: number;
  keyed: boolean;
  person: (person: WorkItemPerson) => ReactNode;
  onClose: () => void;
}) {
  const { read, error, reading, more } = useHistory(props.item, props.items);
  const [all, setAll] = useState(false);
  const top = useRef<HTMLElement>(null);
  // It opens over the text, which may be scrolled away. Braced: Chromium's scrollIntoView returns a promise, which
  // React would call as the cleanup when the history closes.
  useEffect(() => {
    top.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  const chip = useKeys()("devops.history");
  const changes = read?.changes ?? [];
  const hidden = all ? 0 : Math.max(0, changes.length - FIRST);
  const count =
    read && read.before === null ? `, ${changes.length} ${changes.length === 1 ? "change" : "changes"}` : "";
  const older = () => {
    setAll(true);
    if (hidden === 0) more();
  };
  return (
    <section ref={top} className="kd-item-section" aria-label="History">
      <h3 className="kd-item-caps">History{count}</h3>
      <div className="kd-item-tile">
        {changes.length > 0 && (
          <ul className="kd-item-history">
            {changes.slice(0, changes.length - hidden).map((change) => (
              <Change key={change.id} {...{ change, now: props.now, person: props.person }} />
            ))}
          </ul>
        )}
        {error !== null && (
          <p className="kd-item-error" role="alert">
            Couldn't read the history: {error}
          </p>
        )}
        <div className="kd-item-history-foot">
          {reading && (
            <p className="kd-item-note" role="status">
              Reading the history…
            </p>
          )}
          {!reading && <More {...{ read, hidden, failed: error !== null }} onRetry={more} onOlder={older} />}
          <Button variant="quiet" {...(props.keyed && { kbd: chip })} onClick={props.onClose}>
            Close
          </Button>
        </div>
      </div>
    </section>
  );
}
