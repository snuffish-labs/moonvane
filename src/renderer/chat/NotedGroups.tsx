import type { ChecklistItem, Choice, ProviderId } from "@moonvane/core/protocol";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { Folded } from "../find/unfold.js";
import { ChatMark } from "../help/ChatMark.js";
import { providerName } from "../parts/provider-badge.js";
import { useArrival } from "./motion.js";
import { standing, type TurnNoted } from "./noted.js";
import { Word } from "./Receipt.js";
import { NewestTurnContext } from "./session-links.js";

const SAID = { done: "Done: ", doing: "Under way: ", waiting: "" };

function Item({ text, status }: ChecklistItem) {
  const ref = useArrival<HTMLLIElement>("step");
  return (
    <li ref={ref} className="kd-noted-item" data-status={status}>
      {status === "doing" ? <Spark size={14} /> : <StatusRing state={status === "done" ? "done" : "idle"} size={14} />}
      <span>
        {SAID[status] && <span className="kd-sr-only">{SAID[status]}</span>}
        {text}
      </span>
    </li>
  );
}

function Items({ items }: { items: readonly ChecklistItem[] }) {
  if (items.length === 0) return null;
  return (
    <ul>
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: two items can say the same, and the list keeps its order.
        <Item key={i} {...item} />
      ))}
    </ul>
  );
}

function Head({ title, aside, marked }: { title: string; aside: string; marked: boolean }) {
  return (
    <h4 className="kd-receipt-head">
      <span>
        {title}
        {marked && <ChatMark part="chat.checklist" />}
      </span>
      <span className="kd-receipt-aside">
        <Word key={aside}>{aside}</Word>
      </span>
    </h4>
  );
}

function List(props: {
  items: readonly ChecklistItem[];
  stands: [from: number, to: number];
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const { items, open, onOpen } = props;
  const ref = useArrival<HTMLElement>("step");
  const [from, to] = props.stands;
  const all = items.length;
  const done = items.filter((i) => i.status === "done").length;
  const newest = useContext(NewestTurnContext);
  const pressed = useRef(false);
  // The button you pressed goes, and the one that takes its place has the focus instead.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it is the list opening or folding that takes the button.
  useLayoutEffect(() => {
    if (pressed.current) ref.current?.querySelector<HTMLElement>(".kd-receipt-more")?.focus({ preventScroll: true });
    pressed.current = false;
  }, [open]);
  const press = () => {
    pressed.current = true;
    onOpen(!open);
  };
  const fold = (label: string) => (
    <button type="button" className="kd-receipt-more" aria-expanded={open} onClick={press}>
      {label}
    </button>
  );
  const folded = (part: readonly ChecklistItem[]) => (
    <Folded open={open} onUnfold={() => onOpen(true)}>
      {() => <Items items={part} />}
    </Folded>
  );
  return (
    <section ref={ref} className="kd-receipt-group">
      <Head title="Checklist" marked={newest} aside={done === all ? `${done} done` : `${done} of ${all}`} />
      <div className="kd-noted-items">
        {!open && from > 0 && fold(from === all ? `Show all ${all}` : `${from} done`)}
        {folded(items.slice(0, from))}
        <Items items={items.slice(from, to)} />
        {folded(items.slice(to))}
        {!open && to < all && fold(`${all - to} more`)}
        {open && to - from < all && fold("Fold the list")}
      </div>
    </section>
  );
}

function Chosen({ choice, over, why }: Choice) {
  const ref = useArrival<HTMLLIElement>("step");
  return (
    <li ref={ref}>
      {choice}
      <p>
        Instead of {over}: {why}
      </p>
    </li>
  );
}

function Choices({ choices, provider }: { choices: readonly Choice[]; provider?: ProviderId | undefined }) {
  const ref = useArrival<HTMLElement>("step");
  return (
    <section ref={ref} className="kd-receipt-group">
      <Head title={`Choices ${providerName(provider)} made`} marked={false} aside={String(choices.length)} />
      <ul className="kd-choices">
        {choices.map((made, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: choices are only added, at the end.
          <Chosen key={i} {...made} />
        ))}
      </ul>
    </section>
  );
}

/** Over a turn's receipt: what Claude set out to do and how far it is, and what it settled for the user. */
export function NotedGroups({
  noted,
  live,
  provider,
}: {
  noted: TurnNoted;
  live: boolean;
  provider?: ProviderId | undefined;
}) {
  const [open, setOpen] = useState(false);
  const { choices } = noted;
  // Its process can go without a word, and then nothing is under way either.
  const items = live
    ? noted.items
    : noted.items.map((i) => (i.status === "doing" ? { ...i, status: "waiting" as const } : i));
  if (items.length === 0 && choices.length === 0) return null;
  const stands = standing(items, live);
  const folded = !open && stands[0] === stands[1];
  return (
    <div className="kd-receipt kd-noted" data-live={live || undefined} data-folded={folded || undefined}>
      <div className="kd-receipt-groups">
        {items.length > 0 && <List items={items} stands={stands} open={open} onOpen={setOpen} />}
        {choices.length > 0 && <Choices choices={choices} provider={provider} />}
      </div>
    </div>
  );
}
