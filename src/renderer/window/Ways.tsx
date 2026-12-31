import type { Way } from "../../shared/ipc.js";
import { systemText } from "../../shared/key-map.js";
import { WAY_KEYS } from "../keys.js";

const ARROWS = [
  { way: "back", name: "Go back", path: "M10 3.5 5.5 8l4.5 4.5" },
  { way: "forward", name: "Go forward", path: "M6 3.5 10.5 8 6 12.5" },
] as const;

/** Back and Forward in the title bar (board BF-arrows), each off where there is nowhere to go. */
export function Ways(p: { ways: Record<Way, boolean>; onWay: (way: Way) => void; mac: boolean }) {
  return (
    <span className="kd-titlebar-ways">
      {ARROWS.map(({ way, name, path }) => (
        <button
          key={way}
          type="button"
          aria-label={name}
          title={`${name} (${systemText(WAY_KEYS[way], p.mac)})`}
          disabled={!p.ways[way]}
          onClick={() => p.onWay(way)}
        >
          <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
            <path d={path} />
          </svg>
        </button>
      ))}
    </span>
  );
}
