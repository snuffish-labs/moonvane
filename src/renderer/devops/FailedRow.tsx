// A row of My work that needs you: its build failed (plan DO17, board my-build-failed). It opens in place to why, and a
// session that fixes it.

import { type ExplainedBuild, numberOfKey } from "@moonvane/azure-devops/protocol";
import { CircleX } from "lucide-react";
import type { ComponentProps, KeyboardEvent } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { isKey, useKeys } from "../bound-keys.js";
import { PullLink } from "../linked.js";
import { type Column, ListRow } from "../list/ListGroup.js";
import { BuildLog, buildWay, fixable, logUrl, whyOf } from "../parts/FailedBuild.js";
import { TypeIcon } from "../parts/TypeIcon.js";
import type { Failed } from "./groups.js";
import { onGitHub } from "./host.js";
import { RowToggle } from "./RowToggle.js";
import { asksFor } from "./sprint/keys.js";
import { ageSince } from "./when.js";

/** Why a build failed, the log around it, and what you can do. `keys`: those of its buttons that answer to one. */
export function BuildSays(props: { build: ExplainedBuild; keys: { fix: boolean; log: boolean }; onFix: () => void }) {
  const { build, keys, onFix } = props;
  const chips = useKeys();
  return (
    <>
      <p>{whyOf(build)}</p>
      <BuildLog build={build} />
      <div className="kd-work-ways">
        {fixable(build) && (
          <Button variant="primary" {...(keys.fix ? { kbd: chips("devops.start") } : {})} onClick={onFix}>
            Fix in a session
          </Button>
        )}
        <a className="kd-button" data-variant="secondary" href={logUrl(build)} target="_blank" rel="noreferrer">
          {buildWay(build)} ↗{keys.log && <Kbd keys={chips("devops.log")} />}
        </a>
      </div>
    </>
  );
}

/** `keys` on the row's first build: those that start a session and open the log are its own. */
function Build(props: { build: ExplainedBuild; now: number; keys: boolean; onFix: () => void }) {
  const { build, now, keys, onFix } = props;
  const { organization, project, repositoryId, repository, branch, pull, pipeline, finished } = build;
  const at = [organization, project, "_git", repositoryId, "pullrequest", String(pull)].map(encodeURIComponent);
  const hub = onGitHub(build);
  // A pull request on GitHub is known by its repository's owner.
  const asked = { organization: hub ? (organization.split("/")[0] ?? "") : organization, repositoryId, id: pull ?? 0 };
  return (
    <div className="kd-work-failed">
      <div>
        <BuildSays build={build} keys={{ fix: keys, log: keys }} onFix={onFix} />
      </div>
      <div>
        <h3 className="kd-item-caps">{build.elsewhere ? "Check" : "Build"}</h3>
        <p className="kd-work-branch">
          <CircleX size={14} aria-hidden="true" /> {branch}
          <span className="kd-list-number">{ageSince(finished, now)}</span>
        </p>
        <p className="kd-work-note">
          {pipeline} in {repository}
        </p>
        {pull !== null && (
          <PullLink
            pull={asked}
            url={hub ? `https://github.com/${organization}/pull/${pull}` : `https://dev.azure.com/${at.join("/")}`}
          >
            Pull request {numberOfKey(asked)}
          </PullLink>
        )}
      </div>
    </div>
  );
}

/** What its second line starts with; a build without an item has no number to start it with. */
function placeOn({ item, builds, named }: Failed & { named: boolean }): string | null {
  if (!item) return builds[0].repository;
  return named ? item.project : null;
}

export function FailedRow(
  props: Failed & {
    now: number;
    columns: readonly Column[];
    /** What its second line says after that the build failed. */
    note: string | null;
    cells: readonly (string | null)[];
    picked: boolean;
    /** Whether the picked row's item shows beside the list, so one click only picks. */
    beside: boolean;
    /** Whether the row says its team or repository. */
    named: boolean;
    open: boolean;
    onPick: () => void;
    onToggle: (open: boolean) => void;
    /** Opens the item's page. */
    onOpen: () => void;
    onFix: (build: ExplainedBuild) => void;
    /** The key that starts a session, on an item whose build none can be started from. */
    onStart: (e: KeyboardEvent) => void;
    /** Its right-click menu, with what its first build offers. */
    menuWith: (own: readonly MenuAction[]) => NonNullable<ComponentProps<typeof ListRow>["menu"]>;
  },
) {
  const { item, builds, now, columns, note, cells, picked, beside, open, onPick, onToggle, onOpen, onFix, onStart } =
    props;
  const [first] = builds;
  const title = item?.title ?? first.branch;
  const chips = useKeys();
  const openLog = () => window.open(logUrl(first), "_blank", "noopener");
  const menu = props.menuWith([
    ...(fixable(first)
      ? [{ label: "Fix in a session", keys: chips("devops.start"), onSelect: () => onFix(first) }]
      : []),
    { label: buildWay(first), keys: chips("devops.log"), onSelect: openLog },
  ]);
  const onKey = (e: KeyboardEvent) => {
    const asked = asksFor(e);
    if (asked) {
      e.preventDefault();
      if (asked === "close") e.currentTarget.querySelector<HTMLElement>(".kd-list-title")?.focus();
      onToggle(asked === "open");
      return;
    }
    if (e.repeat) return;
    if (isKey(e.nativeEvent, "devops.log")) {
      e.preventDefault();
      openLog();
    } else if (isKey(e.nativeEvent, "devops.start") && fixable(first)) {
      e.preventDefault();
      onFix(first);
    } else onStart(e);
  };
  return (
    <ListRow
      icon={
        <span className="kd-sprint-mark">
          <RowToggle title={title} open={open} onToggle={onToggle} />
          {item ? <TypeIcon type={item.type} /> : <CircleX size={14} aria-hidden="true" />}
        </span>
      }
      title={title}
      number={item ? `#${item.id}` : ""}
      under={{
        place: placeOn(props),
        note: (
          <span className="kd-work-standing">
            <span className="kd-work-bad">
              ✗ {builds.length === 1 ? "Build failed" : `${builds.length} builds failed`}
            </span>
            {note && <span>{note}</span>}
          </span>
        ),
      }}
      picked={picked}
      onFocus={onPick}
      onOpen={item ? onOpen : () => onToggle(!open)}
      onPick={beside && item ? onPick : undefined}
      onKeyDown={onKey}
      columns={columns}
      cells={cells}
      menu={menu}
      body={
        open ? (
          <div className="kd-work-builds">
            {builds.map((b) => (
              <Build key={`${b.url} ${b.finished}`} build={b} now={now} keys={b === first} onFix={() => onFix(b)} />
            ))}
          </div>
        ) : null
      }
    />
  );
}
