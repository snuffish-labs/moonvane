// The Tour (plan TR3, boards TR-*): every feature in groups in the sidebar's place, and the picked feature's page in the
// rest of the window: what it does, where to find it, and a button to where it is.

import { type ReactNode, useEffect, useState } from "react";
import type { KeyMap } from "../../shared/key-map.js";
import { Button } from "../../ui/components/Button.js";
import { typing } from "../keys.js";
import { type Feature, type FeatureGroup, written } from "./features/feature.js";
import { FEATURE_GROUPS } from "./features/index.js";
import { type PlaceActs, placeAt } from "./open-place.js";
import type { TourAt } from "./place.js";
import "./tour.css";

const FEATURES = FEATURE_GROUPS.flatMap((group) => group.features.map((feature) => ({ feature, group })));

/** The feature shown: the one asked for, else the list's first. */
function pickedIn(id: string | null): { feature: Feature; group: FeatureGroup } {
  const picked = FEATURES.find((f) => f.feature.id === id) ?? FEATURES[0];
  if (!picked) throw new Error("The Tour has no features");
  return picked;
}

type Props = {
  at: TourAt;
  onAt: (change: (was: TourAt) => TourAt) => void;
  /** Back to the view the Tour was opened from: the button over the list, and Esc outside a field. */
  onBack: () => void;
  /** Names the shown feature, for the title bar. */
  onShown: (name: string) => void;
  /** The leader, hint and command line keys as they are bound. */
  keys: KeyMap;
  acts: PlaceActs;
  mac: boolean;
};

/** Whether a key is pressed once, by itself, in the Tour: not in a field or a sheet over it. */
const isPlain = (e: KeyboardEvent) =>
  !(e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) &&
  !(e.target instanceof Element && e.target.closest('[role="dialog"]'));

export function TourView({ at, onAt, onBack, onShown, keys, acts, mac }: Props) {
  const { feature, group } = pickedIn(at.feature);
  const say = (text: string) => written(text, mac, keys);
  const name = say(feature.name);
  // One group is open at a time: the picked feature's, until you open or close one.
  const [open, setOpen] = useState<{ group: string | null; for: string }>({ group: group.name, for: feature.id });
  if (open.for !== feature.id) setOpen({ group: group.name, for: feature.id });
  const place = feature.place && placeAt(feature.place, acts, onBack);

  useEffect(() => onShown(name), [onShown, name]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPlain(e)) return;
      const act = e.key === "Escape" ? onBack : e.key === "g" ? place?.open : undefined;
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="kd-tour">
      <nav className="kd-tour-nav" aria-label="Features" data-nav-list=".kd-tour-group, .kd-tour-feature">
        <Button variant="secondary" kbd="Esc" onClick={onBack}>
          Back to your sessions
        </Button>
        <p className="kd-tour-count">{FEATURES.length} features</p>
        {FEATURE_GROUPS.map((g) => (
          <Group
            key={g.name}
            group={g}
            open={open.group === g.name}
            picked={g === group ? feature.id : null}
            say={say}
            onOpen={(to) => setOpen({ group: to ? g.name : null, for: feature.id })}
            onPick={(id) => onAt((was) => ({ ...was, feature: id }))}
          />
        ))}
      </nav>
      <div className="kd-tour-main" key={feature.id}>
        <header className="kd-tour-head">
          <div>
            <h1>{name}</h1>
            <p className="kd-tour-meta">
              {[group.name, feature.keys && say(feature.keys), feature.noDemonstration && "no demonstration"]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          {place && (
            <Button variant="secondary" kbd="G" onClick={place.open}>
              Open {place.name}
            </Button>
          )}
        </header>
        <p className="kd-tour-does">{say(feature.does)}</p>
        <dl className="kd-tour-facts">
          <Fact name="Way in">{say(feature.wayIn)}</Fact>
          {feature.needs && <Fact name="Needs">{feature.needs}</Fact>}
          {feature.noDemonstration && <Fact name="Demonstration">None. {feature.noDemonstration}</Fact>}
        </dl>
      </div>
    </div>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Group(props: {
  group: FeatureGroup;
  open: boolean;
  /** The picked feature's id, where it is one of these. */
  picked: string | null;
  say: (text: string) => string;
  onOpen: (open: boolean) => void;
  onPick: (id: string) => void;
}) {
  const { group, open, picked, say, onOpen, onPick } = props;
  return (
    <>
      <button
        type="button"
        className="kd-tour-group"
        aria-expanded={open}
        data-view-focus={(picked !== null && !open) || undefined}
        onClick={() => onOpen(!open)}
      >
        <svg width={16} height={16} viewBox="0 0 18 18" aria-hidden="true">
          <path d={open ? "M4.5 7 9 11.5 13.5 7" : "M7 4.5 11.5 9 7 13.5"} />
        </svg>
        <span className="kd-tour-name">{group.name}</span>
        <span className="kd-tour-number">{group.features.length}</span>
      </button>
      {open &&
        group.features.map((f) => (
          <button
            key={f.id}
            type="button"
            className="kd-tour-feature"
            aria-current={f.id === picked ? "page" : undefined}
            data-view-focus={f.id === picked || undefined}
            title={say(f.name)}
            onClick={() => onPick(f.id)}
          >
            <span className="kd-tour-name">{say(f.name)}</span>
          </button>
        ))}
    </>
  );
}
