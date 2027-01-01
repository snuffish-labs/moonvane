import type { CameHome as Came } from "@moonvane/core/protocol";
import { broughtWords } from "../../shared/brought.js";
import { clockTime } from "../clock.js";

/** Where a session went on on this computer, in Claude's column (board SV-came). */
export function CameHome({ at, from, commits, files, today }: Came & { today: string }) {
  const work = broughtWords({ commits, files });
  return (
    <p className="kd-came-home">
      <span>
        Came home from {from} at {clockTime(at, Date.parse(today))}
        {work && ` with ${work}`}
      </span>
    </p>
  );
}
