import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Fragment, type KeyboardEvent, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { useActiveInView, usePointerMoved } from "../in-view.js";
import { isMac, modKey } from "../keys.js";
import { stepTabs } from "../tabs.js";
import {
  findItems,
  ITEMS_PREFIX,
  type PaletteItem,
  type PaletteTab,
  PULLS_PREFIX,
  paletteTabs,
  tabItems,
} from "./items.js";
import { type LookUp, useNumbered } from "./numbered.js";
import "./palette.css";

/** What ↵ does with an item: with ⌘ (Ctrl off a Mac) it starts a session from one that can. */
const meant = (e: Pick<KeyboardEvent, "metaKey" | "ctrlKey">, { run, start }: PaletteItem) =>
  start && (e.metaKey || e.ctrlKey) ? start : run;

/** The key that starts a session from the highlighted item, when it can. */
const StartKey = ({ item }: { item: PaletteItem }) =>
  item.start && (
    <span className="kd-palette-start">
      Start with Claude <Kbd keys={modKey(isMac(), "↵")} />
    </span>
  );

/**
 * The palette (⌘K, plan M2 P1): a search over the queue, the sessions and the window's commands. ↑ and ↓ move, ↵ runs
 * the highlighted item and closes; Tab and ⇧Tab switch between All and one group. All lists only each group's newest
 * until something is typed; then only the tabs with matches stay, each with its count. MoonVane's window mounts it while
 * open, so each open starts empty on All. `lookUp` reads a work item by the number typed after `#`.
 */
export function Palette(props: { items: readonly PaletteItem[]; lookUp: LookUp; onClose: () => void }) {
  const { lookUp, onClose } = props;
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<PaletteTab>("All");
  const numbered = useNumbered(query, props.items, lookUp);
  const items = [...props.items, ...numbered.items];
  const found = findItems(items, query);
  const tabs = paletteTabs(found, query);
  // A picked tab whose matches are all gone shows All, and comes back when its matches do.
  const tab = tabs.some((t) => t.tab === picked) ? picked : "All";
  const { shown, more } = tabItems(found, tab, query);
  const pick = (next: PaletteTab) => {
    setPicked(next);
    setActive(0);
  };
  const current = shown[Math.min(active, shown.length - 1)];
  // Only offered once Azure DevOps has synced some, as the prefix finds nothing before.
  const prefixes = [
    ...(items.some((item) => item.group === "Work items") ? [`${ITEMS_PREFIX} items`] : []),
    ...(items.some((item) => item.group === "Pull requests") ? [`${PULLS_PREFIX} PRs`] : []),
  ];
  useActiveInView(current && `kd-palette-${current.id}`, shown.map((item) => item.id).join("\n"));
  const moved = usePointerMoved();
  const run = (item: PaletteItem, act = item.run) => {
    onClose();
    act();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Focus stays in the search: Tab steps through the tabs instead of leaving it.
    if (
      stepTabs(
        e,
        tabs.map((t) => t.tab),
        tab,
        pick,
      )
    )
      return;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step !== 0 && shown.length > 0) {
      e.preventDefault();
      setActive((i) => (Math.min(i, shown.length - 1) + step + shown.length) % shown.length);
    } else if (e.key === "Enter" && current) {
      e.preventDefault();
      run(current, meant(e, current));
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-palette" aria-label="Palette" initialFocus=".kd-palette-find">
        <div className="kd-palette-search">
          <input
            className="kd-palette-find"
            role="combobox"
            aria-expanded="true"
            aria-controls="kd-palette-list"
            aria-activedescendant={current ? `kd-palette-${current.id}` : undefined}
            aria-label="Jump to a card, a session, a command or a setting"
            placeholder="Jump to a card, a session, a command or a setting"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
          {prefixes.map((prefix) => (
            <span key={prefix} className="kd-palette-hint">
              {prefix}
            </span>
          ))}
        </div>
        <div className="kd-palette-tabs" role="tablist" aria-label="Show">
          {tabs.map(({ tab: t, count }) => (
            <button
              key={t}
              type="button"
              role="tab"
              className="kd-palette-tab"
              aria-selected={t === tab}
              aria-controls="kd-palette-list"
              tabIndex={-1}
              onClick={() => pick(t)}
            >
              {t}
              {count !== null && <span className="kd-palette-count"> {count}</span>}
            </button>
          ))}
          <Kbd keys="⇥" />
        </div>
        <div id="kd-palette-list" className="kd-palette-list" role="listbox" aria-label="Results">
          {shown.length === 0 && (
            <p className="kd-palette-note" role="status">
              {numbered.note ??
                `${query.trim() ? `Nothing matches “${query.trim()}”` : "Nothing here yet"}${tab === "All" ? "" : ` in ${tab}`}.`}
            </p>
          )}
          {[...new Set(shown.map((item) => item.group))].map((group) => {
            const rows = shown.filter((item) => item.group === group);
            return (
              rows.length > 0 && (
                <Fragment key={group}>
                  <div className="kd-palette-group" role="presentation">
                    {group}
                  </div>
                  {rows.map((item) => (
                    // Keys stay in the search box (aria-activedescendant); a click runs the item too.
                    // biome-ignore lint/a11y/useKeyWithClickEvents: ↑ ↓ ↵ are handled on the combobox that owns this list.
                    <div
                      key={item.id}
                      id={`kd-palette-${item.id}`}
                      className="kd-palette-item"
                      role="option"
                      tabIndex={-1}
                      aria-selected={item === current}
                      onClick={() => run(item)}
                      onMouseMove={(e) => moved(e) && setActive(shown.indexOf(item))}
                    >
                      <span className="kd-palette-text">
                        <span className="kd-palette-label">
                          {item.tag && <span className="kd-palette-tag">{item.tag} </span>}
                          {item.label}
                        </span>
                        {item.detail && <span className="kd-palette-detail">{item.detail}</span>}
                      </span>
                      {item.keys && <Kbd keys={item.keys} />}
                      {item === current && <StartKey item={item} />}
                    </div>
                  ))}
                  {more.has(group) && (
                    <div className="kd-palette-more" role="presentation">
                      {more.get(group)} more under {group}
                    </div>
                  )}
                </Fragment>
              )
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
