import { wordsOf } from "../../shared/cards.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { HelpMark } from "../help/HelpMark.js";
import { AskedMark, PassedOn } from "./Asked.js";
import { helpOf, type Listed } from "./place.js";
import { RowLines } from "./RowLines.js";
import { rowAbout, rowOf } from "./row.js";

/** What Needs you says of an entry beside its own words. */
export type EntryWhere = {
  item: Listed;
  /** Its repository or project; null where that says nothing. */
  place: string | null;
  /** The session it waits in, or what it names on its host. */
  about: string;
  waited: string;
};

const failed = (item: Listed) => "plan" in item && item.plan.state !== "handoff";

/** An entry's row in the list; `open` while the entry stands beside it. */
export function EntryRow(
  props: EntryWhere & {
    open: boolean;
    now: number;
    menu: Omit<Parameters<typeof ContextMenu>[0], "children" | "className">;
    onOpen: () => void;
    /** Goes where the entry is answered. */
    onGo: () => void;
  },
) {
  const { item, place, about, waited, open, now, menu, onOpen, onGo } = props;
  const where = [place, rowAbout(item, about)].filter((s) => s !== null).join(" ");
  return (
    <ContextMenu className="kd-needs-menu" {...menu}>
      <button
        id={`kd-needs-${item.card.id}`}
        type="button"
        className="kd-needs-row"
        aria-current={open || undefined}
        onClick={onOpen}
        onDoubleClick={onGo}
      >
        <RowLines {...rowOf(item, now)} age={waited}>
          {"asked" in item && item.asked.passedOn && <PassedOn why={item.asked.passedOn.why} />}
          {item.card.kind !== "asked" && (
            <span className="kd-needs-kind" data-tone={failed(item) ? "error" : undefined}>
              {wordsOf(item).kind}
            </span>
          )}
          <span className="kd-needs-row-where" title={where}>
            {where}
          </span>
        </RowLines>
      </button>
    </ContextMenu>
  );
}

/** The open entry's first line: what it is, where, and how long it has waited. */
export function EntryHead({ item, place, about, waited }: EntryWhere) {
  const { kind } = wordsOf(item);
  const part = helpOf(item);
  const help = part && <HelpMark part={part} />;
  if (item.card.kind === "asked")
    return (
      <p className="kd-needs-card-head">
        <AskedMark />
        <span className="kd-needs-kind" data-tone="quiet">
          {kind} · {about}
        </span>
      </p>
    );
  if ("plan" in item)
    return (
      <p className="kd-needs-card-head">
        <StatusRing state={failed(item) ? "error" : "waiting"} size={12} />
        <span className="kd-needs-plan-title">{item.plan.plan}</span>
        <span className="kd-needs-plan-badge" data-tone={failed(item) ? "error" : undefined}>
          {kind}
        </span>
        {help}
        <span className="kd-needs-age">
          {item.plan.folder} · {waited}
        </span>
      </p>
    );
  return (
    <p className="kd-needs-card-head">
      <StatusRing state="waiting" size={12} />
      {place !== null && <span className="kd-needs-kind">{place} ·</span>}
      <span className="kd-needs-kind">
        {kind} · {about}
      </span>
      {help}
      <span className="kd-needs-age">{waited}</span>
    </p>
  );
}
