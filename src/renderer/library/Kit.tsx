// The Library's Macros and Tokens shelves (plan LB8): what each project's kit has beside its templates. They are shown
// here and edited as text, in the kit's `macros.kdl` and `tokens.kdl`.

import { NO_MACROS } from "@moonvane/dsl";
import { Blocks, Palette } from "lucide-react";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { shortPath } from "../window/sessions.js";
import { Drawn } from "./Drawn.js";
import type { KitTab } from "./place.js";
import type { KitGroup, KitRow } from "./shelves.js";

/** Their names aren't written over them: each says what it is. */
const COLUMNS: Record<KitTab, readonly Column[]> = {
  macros: [{ name: "Takes", width: "minmax(0, 320px)", quiet: true }],
  tokens: [{ name: "Value", width: "minmax(0, 320px)", quiet: true }],
};

/** The macros or the tokens of each kit, a line for each under its project. */
export function KitList(props: {
  kind: KitTab;
  groups: readonly KitGroup[];
  /** The macro whose panel shows; a token has none. */
  shown: KitRow | undefined;
  onPick: (row: KitRow) => void;
}) {
  const { kind, groups, shown, onPick } = props;
  const columns = COLUMNS[kind];
  return (
    <GroupedList columns={columns}>
      {groups.map((group) => (
        <ListGroup key={group.folder} title={group.title} count={group.rows.length}>
          {group.problems.length > 0 && (
            <li className="kd-library-shelf-says">
              {group.problems.map((problem) => (
                <p key={problem} className="kd-library-error" role="alert">
                  {problem}
                </p>
              ))}
            </li>
          )}
          {group.rows.map((row) => (
            <ListRow
              key={row.key}
              icon={kind === "macros" ? <Blocks /> : <Palette />}
              title={row.name}
              number=""
              picked={row.key === shown?.key}
              onFocus={() => onPick(row)}
              onPick={() => onPick(row)}
              onOpen={() => onPick(row)}
              columns={columns}
              cells={[<code key="says">{row.says || "nothing"}</code>]}
            />
          ))}
        </ListGroup>
      ))}
    </GroupedList>
  );
}

/** The picked macro whole: what it takes, and what it draws when each param gets its own name as its value. */
export function MacroPanel({ row, folder }: { row: KitRow; folder: string }) {
  const { params = [], drawn } = row.macro ?? {};
  return (
    <aside className="kd-library-panel" aria-label="Macro">
      <h2 className="kd-library-panel-title">{row.name}</h2>
      <p className="kd-library-panel-meta">.moonvane/surfaces/macros.kdl · {shortPath(folder)}</p>
      <p className="kd-library-note">A macro is edited as text, in that file.</p>
      <h3 className="kd-library-panel-head">Takes</h3>
      <p className="kd-library-panel-text kd-library-takes">
        {params.length === 0 ? "Nothing." : params.map((p) => <code key={p}>{p}=</code>)}
      </p>
      <h3 className="kd-library-panel-head">What it draws, with example values</h3>
      {drawn && "source" in drawn && <Drawn source={drawn.source} macros={NO_MACROS} />}
      {drawn && "why" in drawn && (
        <p className="kd-library-note">
          It can't be drawn with its params' names as their values, only in a surface that gives it real ones:{" "}
          {drawn.why}
        </p>
      )}
    </aside>
  );
}
