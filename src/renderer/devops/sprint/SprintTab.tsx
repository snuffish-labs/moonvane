// DevOps' Sprint tab (plan DO3): the head with the team's name, and what the page shows for the sprint as last read.

import type { Team } from "@moonvane/azure-devops/protocol";
import type { SprintBridge } from "../../../shared/ipc.js";
import type { SprintLook } from "../../../shared/settings.js";
import { Button } from "../../../ui/components/Button.js";
import { EmptyState } from "../../../ui/components/EmptyState.js";
import { modKey } from "../../keys.js";
import type { SprintWords } from "../groups.js";
import type { OpenItem } from "../item/WorkItemPage.js";
import { type Place, START } from "../place.js";
import { Reading } from "../Reading.js";
import { WorkBand } from "../WorkBand.js";
import { agoSince } from "../when.js";
import { sprintStatus } from "./progress.js";
import { SprintNav } from "./SprintNav.js";
import { SprintView } from "./SprintView.js";
import { TeamMenu } from "./TeamMenu.js";
import { nameAt, type SprintState } from "./useSprint.js";

const mac = navigator.userAgent.includes("Macintosh");

function readWhen({ read, reading, error, at }: SprintState, now: number): string {
  if (reading) return "reading…";
  return read ? `${error ? "read" : "synced"} ${agoSince(at, now)}` : "not read";
}

/** What the breadcrumb and the status bar say while the tab shows. */
export function sprintWords(state: SprintState): SprintWords {
  const { read, reading } = state;
  const at = nameAt(state);
  if (at && at.id !== read?.sprint?.id)
    return { crumb: at.name, status: reading ? `Reading ${at.name}…` : `Couldn't read ${at.name}` };
  if (read?.sprint) return { crumb: read.sprint.name, status: sprintStatus(read.sprint) };
  if (!read) return { crumb: "Sprint", status: reading ? "Reading the sprint…" : "Nothing read yet" };
  return { crumb: "Sprint", status: read.team ? "No sprint" : "No team followed" };
}

/** The head while a team's sprint shows: the team's name, and the menu that follows another. */
export function SprintHead(props: {
  state: SprintState;
  team: Team | null;
  now: number;
  bridge: SprintBridge;
  onFollow: (team: Team) => void;
  onSettings: () => void;
}) {
  const { state, team, now, bridge, onFollow, onSettings } = props;
  if (!team)
    return (
      <header className="kd-work-head">
        <h1 className="kd-work-title">DevOps</h1>
      </header>
    );
  const [organization, project, name] = [team.organization, team.projectId, team.name].map(encodeURIComponent);
  // Without a sprint's path, Azure DevOps shows the current one.
  const path =
    nameAt(state)
      ?.path.split("\\")
      .map((p) => `/${encodeURIComponent(p)}`) ?? [];
  return (
    <header className="kd-work-head">
      <h1 className="kd-work-title">{team.name}</h1>
      <TeamMenu team={team} teams={bridge.teams} onFollow={onFollow} onSettings={onSettings} />
      <span className="kd-work-read">{readWhen(state, now)}</span>
      <a
        className="kd-button"
        data-variant="secondary"
        href={`https://dev.azure.com/${organization}/${project}/_sprints/taskboard/${name}${path.join("")}`}
        target="_blank"
        rel="noreferrer"
      >
        Open in Azure DevOps ↗
      </a>
    </header>
  );
}

/** Why the sprint that shows is from an earlier read. */
export function SprintBand(props: { state: SprintState; now: number; onRetry: () => void; onSignIn: () => void }) {
  const { state, ...rest } = props;
  const { read, at, error } = state;
  if (!read || !error || nameAt(state)?.id !== read.sprint?.id) return null;
  const work = { at, failures: [], error: error.text, signInRefused: error.refused, offline: false, next: null };
  return <WorkBand work={work} {...rest} />;
}

/** Another sprint starts from its first row. */
function placeIn(team: string, sprint: string, place: Place): Place {
  const at = `${team}/${sprint}`;
  return place.sprint === at ? place : { ...START, sprint: at };
}

export function SprintPage(props: {
  state: SprintState;
  now: number;
  place: Place;
  onPlace: (change: (was: Place) => Place) => void;
  look: SprintLook;
  onLook: (look: SprintLook) => void;
  onOpen: (item: OpenItem) => void;
  onReadNow: () => void;
  onGoTo: (id: string) => void;
  onSettings: () => void;
}) {
  const { state, now, place, onPlace, look, onLook, onOpen, onReadNow, onGoTo, onSettings } = props;
  const { read, error } = state;
  const fix = error?.refused ? (
    <Button variant="secondary" kbd={modKey(mac, ",")} onClick={onSettings}>
      Sign in again
    </Button>
  ) : (
    <Button variant="secondary" kbd={modKey(mac, "R")} onClick={onReadNow}>
      Try again
    </Button>
  );
  if (!read) {
    if (state.reading) return <Reading what="the sprint" />;
    return (
      <EmptyState scene="signed-out" line={`Couldn't read the sprint. ${error?.text}`}>
        {fix}
      </EmptyState>
    );
  }
  const { team, sprint } = read;
  if (!team)
    return (
      <EmptyState scene="sessions" line="Pick the team whose sprint you follow, and it shows here.">
        <Button variant="secondary" kbd={modKey(mac, ",")} onClick={onSettings}>
          Open Settings
        </Button>
      </EmptyState>
    );
  const at = nameAt(state);
  if (!at)
    return (
      <EmptyState scene="sessions" line={`${team.name} doesn't work in sprints, so there is no sprint to show.`} />
    );
  const here = sprint?.id === at.id ? sprint : null;
  return (
    <>
      <SprintView
        key={team.id}
        nav={<SprintNav sprints={read.sprints} at={at} onGoTo={onGoTo} />}
        sprint={here}
        team={team.name}
        look={look}
        onLook={onLook}
        now={now}
        place={placeIn(team.id, at.id, place)}
        onPlace={(change) =>
          onPlace((was) => {
            const now = placeIn(team.id, at.id, was);
            return { ...now, ...change(now) };
          })
        }
        onOpen={({ id, title }) => onOpen({ organization: team.organization, id, title })}
      >
        {error ? (
          <EmptyState scene="signed-out" line={`Couldn't read ${at.name}. ${error.text}`}>
            {fix}
          </EmptyState>
        ) : (
          <Reading what={at.name} />
        )}
      </SprintView>
    </>
  );
}
