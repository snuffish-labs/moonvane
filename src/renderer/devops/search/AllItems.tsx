// DevOps' All items (plan DO9, boards all-items, all-items-found, all-items-no-match): every open item of the project of
// the team you follow, newest first, and a field that finds any of them, done ones too.

import type { FoundItem, FoundWork } from "@moonvane/azure-devops/protocol";
import { Search as Loupe } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { SearchBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { EmptyState } from "../../../ui/components/EmptyState.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { modKey, typing } from "../../keys.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../../list/ListGroup.js";
import { Avatar } from "../../pulls/Avatar.js";
import { useNear } from "../../review/near.js";
import { sprintOf } from "../groups.js";
import type { OpenItem } from "../item/WorkItemPage.js";
import { Reading } from "../Reading.js";
import { TypeIcon } from "../TypeIcon.js";
import { ageSince } from "../when.js";
import { type Search, useSearch } from "./useSearch.js";
import "./search.css";

const mac = navigator.userAgent.includes("Macintosh");
const WEEK = 7 * 24 * 60 * 60_000;

const COLUMNS: readonly Column[] = [
  { name: "Part of", width: "minmax(0, 198px)", wideOnly: true },
  { name: "Who", width: "minmax(0, 128px)" },
  { name: "State", width: "minmax(0, 100px)" },
  { name: "Sprint", width: "minmax(0, 88px)", numeric: true, wideOnly: true },
  { name: "Moved", width: "48px", numeric: true },
];

const items = (n: number) => (n === 1 ? "1 item" : `${n} items`);

/** The view's sentence: how much is open and how old, or how much was found. */
export function searchLead({ total, old }: FoundWork, words: string): string {
  if (words) return `${total === 0 ? "No items" : items(total)} with “${words}”`;
  if (total === 0) return "Nothing is open";
  const open = total === 1 ? "1 open item" : `${total} open items`;
  return old ? `${open}, ${old} of them older than a year` : open;
}

/** What came in lately, and the newest of it that nobody has. */
export function newOnes({ items, rest }: FoundWork, now: number): string {
  const fresh = items.filter((i) => now - Date.parse(i.created) < WEEK);
  if (fresh.length === 0) return "None came in over the last week.";
  // Newest first: when all that was read is new, more of the rest may be.
  const least = fresh.length === items.length && rest.length > 0 ? "At least " : "";
  const free = fresh.find((i) => !i.assigned);
  return `${least}${fresh.length} came in over the last week.${free ? ` #${free.id} has nobody.` : ""}`;
}

function Who({ assigned }: Pick<FoundItem, "assigned">) {
  if (!assigned) return "Nobody";
  return (
    <span className="kd-search-who" data-you={assigned.you}>
      <Avatar name={assigned.name} avatar={assigned.avatar} />
      <span>{assigned.you ? "You" : assigned.name}</span>
    </span>
  );
}

/** The end of the list while there is more to read, which it asks for as you come near it. */
function More({ more, onMore }: { more: Extract<Search, { state: "found" }>["more"]; onMore: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  const near = useNear(end, ".kd-work-main");
  const ready = near && more === "idle";
  useEffect(() => {
    if (ready) onMore();
  }, [ready, onMore]);
  return (
    <div ref={end} className="kd-search-more">
      {typeof more === "object" ? (
        <>
          <p role="alert">Couldn't read the next items. {more.error}</p>
          <Button variant="secondary" onClick={onMore}>
            Try again
          </Button>
        </>
      ) : (
        <p>Reading more…</p>
      )}
    </div>
  );
}

function Found(props: {
  words: string;
  work: FoundWork;
  more: Extract<Search, { state: "found" }>["more"];
  now: number;
  onMore: () => void;
  onOpen: (item: OpenItem) => void;
}) {
  const { words, work, more, now, onMore, onOpen } = props;
  const [picked, setPicked] = useState<number | null>(null);
  const shown = work.items.find((i) => i.id === picked) ?? work.items[0];
  return (
    <>
      <GroupedList columns={COLUMNS}>
        <ListGroup title={words ? "Found" : "Newest first"} count={work.total} heads={COLUMNS}>
          {work.items.map((i) => (
            <ListRow
              key={i.id}
              icon={<TypeIcon type={i.type} />}
              title={i.title}
              number={`#${i.id}`}
              onOpen={() => {
                setPicked(i.id);
                onOpen({ organization: work.team.organization, id: i.id, title: i.title });
              }}
              picked={i === shown}
              onFocus={() => setPicked(i.id)}
              columns={COLUMNS}
              cells={[
                i.parent?.title ?? "No parent",
                <Who key="who" assigned={i.assigned} />,
                i.state,
                sprintOf(i),
                ageSince(i.changed, now),
              ]}
            />
          ))}
        </ListGroup>
      </GroupedList>
      {work.rest.length > 0 && <More key={work.rest.length} more={more} onMore={onMore} />}
    </>
  );
}

export function AllItems(props: {
  bridge: SearchBridge;
  now: number;
  onSettings: () => void;
  onOpen: (item: OpenItem) => void;
}) {
  const { bridge, now, onSettings, onOpen } = props;
  const [words, setWords] = useState("");
  const { search, readMore, readAgain } = useSearch(bridge, words);
  const page = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const clear = () => {
    setWords("");
    field.current?.focus();
  };
  // On the window: with no row to focus, the focus is outside this view.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e.target)) return;
      e.preventDefault();
      field.current?.select();
      field.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const onFieldKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && words) {
      // The first Esc clears it; the next leaves the field, as in every other one.
      e.preventDefault();
      e.stopPropagation();
      setWords("");
    } else if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      page.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
    }
  };

  if (search.state === "found" && !search.work)
    return (
      <EmptyState scene="sessions" line="Pick the team you follow, and its project's items show here.">
        <Button variant="secondary" kbd={modKey(mac, ",")} onClick={() => onSettings()}>
          Open Settings
        </Button>
      </EmptyState>
    );
  const work = search.state === "found" ? search.work : null;
  const asked = search.state === "found" ? search.words : "";
  return (
    <div ref={page} className="kd-work-page kd-search">
      <label className="kd-search-find">
        <Loupe size={14} aria-hidden="true" />
        <input
          ref={field}
          type="text"
          aria-label="Find by words or number"
          placeholder="Find by words or number"
          value={words}
          onChange={(e) => setWords(e.target.value)}
          onKeyDown={onFieldKey}
        />
        <Kbd keys="/" />
      </label>
      {search.state === "reading" && <Reading what="all items" />}
      {search.state === "failed" && (
        <EmptyState scene="signed-out" line={`Couldn't read the items. ${search.error}`}>
          <Button variant="secondary" onClick={readAgain}>
            Try again
          </Button>
        </EmptyState>
      )}
      {work && (
        <div role="status">
          <h2 className="kd-work-lead">{searchLead(work, asked)}</h2>
          <p className="kd-work-note">{asked ? "In title and number, open and done." : newOnes(work, now)}</p>
        </div>
      )}
      {work && work.items.length > 0 && (
        <Found
          key={asked}
          words={asked}
          work={work}
          more={search.state === "found" ? search.more : "idle"}
          now={now}
          onMore={readMore}
          onOpen={onOpen}
        />
      )}
      {work && work.items.length === 0 && asked && (
        <EmptyState scene="calm" line="Nothing matches. Azure DevOps can also look in descriptions and comments.">
          <div className="kd-search-fixes">
            <a
              className="kd-button"
              data-variant="secondary"
              href={`https://dev.azure.com/${encodeURIComponent(work.team.organization)}/${encodeURIComponent(work.team.project)}/_search?type=workitem&text=${encodeURIComponent(asked)}`}
              target="_blank"
              rel="noreferrer"
            >
              Search there ↗
            </a>
            <Button variant="secondary" onClick={clear}>
              Clear
            </Button>
          </div>
        </EmptyState>
      )}
    </div>
  );
}
