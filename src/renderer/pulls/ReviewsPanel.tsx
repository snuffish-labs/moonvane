// The Reviews panel of a pull request (plan RV3, boards RV-reviews and RV-running) and of a session's own changes (RV6b):
// the review skills you can start on it, and the one you follow, with its chat. A run is an ordinary session.

import type { FirstReadState, InboxPull } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, Fragment, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { ReviewSkill } from "../../shared/review-skills.js";
import { startedFirst, tasksWords } from "../../shared/still-runs.js";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { type AskedTurnProps, textOf } from "../ask/AskedTurn.js";
import { useKeys } from "../bound-keys.js";
import { useNow } from "../chat/agents.js";
import { phaseOf } from "../chat/ChatLog.js";
import { ReplyMarkdown } from "../chat/Markdown.js";
import { outcomeOf } from "../chat/outcome.js";
import { type ToolCall, toolOutputs, toolResults, toolStatus } from "../chat/turn.js";
import { type Group, type Item, receiptGroups, turnParts } from "../chat/turn-steps.js";
import { ageOf, clock } from "../clock.js";
import { FIELDS } from "../keys.js";
import { REVIEWS, WithSidePanel } from "../review/panels.js";
import { shortPath } from "../window/sessions.js";
import { numberOf } from "./host.js";
import { AskBox } from "./ReviewChat.js";
import { useRunAsks } from "./RunAsks.js";
import type { Run } from "./skill-runs.js";
import { counted, type Found, type SkillsPanel as Panel, type useReviewsPanel } from "./use-reviews-panel.js";
import "./pulls.css";

const minutes = (ms: number) => Math.max(0, Math.floor(ms / 60_000));
/** "under a minute", "4 min". */
const lasting = (ms: number) => (minutes(ms) === 0 ? "under a minute" : `${minutes(ms)} min`);
const ago = (ms: number) => (minutes(ms) === 0 ? "just now" : `${ageOf(ms)} ago`);

/** In the header on every tab: opens the panel, and says how long a run has worked, or that one waits for you. */
export function ReviewsButton({ panel, now }: { panel: Panel; now: number }) {
  const chips = useKeys();
  const { runs, isShown, toggle } = panel;
  if (!panel.isThere) return null;
  const waits = runs.some((r) => r.state === "waits");
  const works = runs.find((r) => r.state === "works");
  let said: ReactNode = "Reviews";
  if (waits)
    said = (
      <>
        <StatusRing state="waiting" size={14} />
        Review waits
      </>
    );
  else if (works)
    said = (
      <>
        <Spark size={14} label="A review runs" />
        {minutes(now - works.since) === 0 ? "Reviewing" : lasting(now - works.since)}
      </>
    );
  return (
    <span className="kd-reviews-button">
      <Button variant="secondary" kbd={chips("pull.reviews")} aria-pressed={isShown} onClick={toggle}>
        {said}
      </Button>
    </span>
  );
}

type Act = "start" | "answer" | "follow" | "again" | "see";
const ACTS: Record<Act, string> = {
  start: "Start",
  answer: "Answer",
  follow: "Follow",
  again: "Review again",
  see: "See them",
};

/** What a skill's row says, and the one thing to do with it. */
function stateOf(props: Omit<RowProps, "panel"> & { run: Run | null; found: Found | undefined }) {
  const { skill, run, found, from, now } = props;
  const again: Act = run ? "again" : "start";
  if (run?.state === "waits") return { says: "Waits for your answer", act: "answer" as const };
  if (run?.state === "works") return { says: `At work · ${lasting(now - run.since)}`, act: "follow" as const };
  // One you stopped after it handed its findings in still found them.
  if (run?.state === "stopped" && !(run.isRunning && found?.isNewest))
    return { says: run.error ? `Stopped: ${run.error}` : "Stopped", act: again };
  if (!found)
    return run
      ? { says: `Answered in its chat · ${ago(now - run.since)}`, act: "follow" as const }
      : { says: aboutOf(skill, from, now), act: again };
  const { says } = found;
  if (!found.isNewest) return { says, act: again };
  if (found.count > 0) return { says, act: "see" as const };
  return { says, act: run ? ("follow" as const) : again };
}

type RowProps = {
  skill: ReviewSkill;
  panel: Panel;
  /** The repository whose skills aren't yours. */
  from: string;
  now: number;
};

function SkillRow({ skill, panel, from, now }: RowProps) {
  const run = panel.runs.find((r) => r.skill === skill.name) ?? null;
  const found = panel.found.find((f) => f.by === skill.name);
  const { says, act } = stateOf({ skill, run, found, from, now });
  const isFirst = skill.name === panel.first;
  // Nothing goes on in a run that is over, so its chat is there to read.
  const wordsOf = (a: Act) => (a === "follow" && run?.state !== "works" ? "Open the chat" : ACTS[a]);
  const does: Record<Act, () => void> = {
    start: () => void panel.start(skill.name, ""),
    answer: () => panel.follow(skill.name),
    follow: () => panel.follow(skill.name),
    again: () => run && void panel.again(run),
    see: panel.seeFindings,
  };
  const has: Record<Act, boolean> = {
    start: run === null,
    answer: false,
    follow: run !== null,
    again: run !== null && (run.state === "over" || run.state === "stopped"),
    see: found !== undefined && found.count > 0,
  };
  const menu: MenuAction[] = (["start", "follow", "again", "see"] as const)
    .filter((a) => has[a])
    .map((a) => ({ label: a === "see" ? "See the findings" : wordsOf(a), onSelect: does[a] }));
  if (run) menu.push({ label: "Open the session", onSelect: () => panel.openSession(run) });
  return (
    <Row
      name={skill.name}
      says={says}
      title={skill.description}
      menu={menu}
      act={
        <Button
          variant={isFirst ? "primary" : "secondary"}
          {...(isFirst && { kbd: "↵" })}
          aria-label={`${wordsOf(act)}, ${skill.name}`}
          disabled={(act === "start" || act === "again") && panel.isStarting}
          onClick={does[act]}
        >
          {wordsOf(act)}
        </Button>
      }
    />
  );
}

/** What it does in its own words, and where it is from, or when you used it for the one you used last. */
function aboutOf({ description, yours, usedAt }: ReviewSkill, repository: string, now: number): string {
  const from = yours ? "yours" : `from ${repository}`;
  return [description, usedAt === undefined ? from : `used ${clock(usedAt, now).day || "today"}`]
    .filter(Boolean)
    .join(" · ");
}

function Row(props: { name: string; says: string; title?: string; act: ReactNode; menu?: MenuAction[] }) {
  const { name, says, title, act, menu } = props;
  const row = (
    <div className="kd-reviews-row">
      <span className="kd-reviews-what" title={title}>
        <b>{name}</b>
        <span>{says}</span>
      </span>
      {act}
    </div>
  );
  if (!menu) return <li>{row}</li>;
  return (
    <li>
      <ContextMenu top={{ kind: "title", title: name, at: "" }} groups={[menu]}>
        {row}
      </ContextMenu>
    </li>
  );
}

function FirstReadRow({ read, onSee }: { read: FirstReadState; onSee: () => void }) {
  if (read.state === "failed") return null;
  const n = read.state === "read" ? read.read.comments.length : 0;
  const says = {
    queued: "In line to read it",
    reading: "Reads it now",
    read: counted(n, "suggestion"),
  };
  return (
    <Row
      name="Claude's first read"
      says={says[read.state]}
      act={
        n > 0 && (
          <Button variant="secondary" aria-label="See Claude's suggestions" onClick={onSee}>
            See them
          </Button>
        )
      }
    />
  );
}

/** Why there is no skill to start, and what to do about it. */
function noneOf(panel: Panel, pull: InboxPull): string | null {
  const { read } = panel;
  if (!read || "error" in read || read.skills.skills.length > 0) return null;
  if (read.skills.off)
    return `Settings › Accounts has Claude read no code in ${pull.repository}, so no review can start.`;
  if (read.skills.onPull)
    return `Your folder of ${pull.repository} has this pull request checked out, with skills and settings its author could have changed. Switch it to another branch to start a review.`;
  if (read.skills.folder === null)
    return `MoonVane knows no folder of ${pull.repository} on this computer. Open a session in it once, or pick it in Settings › Accounts.`;
  return `Neither ${pull.repository} nor your own skills have one that reviews. One in .claude/skills with "review" in its name shows here.`;
}

/** What the panel says of what is reviewed. */
type On = {
  /** What it is called to a screen reader. */
  label: string;
  /** The repository whose skills aren't yours. */
  from: string;
  /** What stands over the skills, such as Claude's first read. */
  over?: ReactNode;
  /** Why there is no skill to start; null while there is one, or they are still being read. */
  none: string | null;
  /** Where a run is, under the skills. */
  note: string | null;
};

function SkillsList({ panel, on, now, foot }: { panel: Panel; on: On; now: number; foot: ReactNode }) {
  const { read } = panel;
  const { skills } = panel;
  // What runs shows also when its skill isn't listed any more, or the list can't be read.
  const unlisted = panel.runs
    .filter((r) => !skills.some((s) => s.name === r.skill))
    .map((r): ReviewSkill => ({ name: r.skill, description: "", yours: false }));
  return (
    <>
      <h3 className="kd-pulls-caps">Reviews</h3>
      <ul className="kd-reviews-list">
        {on.over}
        {[...skills, ...unlisted].map((skill) => (
          <SkillRow key={skill.name} {...{ skill, panel, from: on.from, now }} />
        ))}
      </ul>
      {on.none && <p className="kd-pulls-note">{on.none}</p>}
      {on.note && skills.length > 0 && <p className="kd-pulls-note">{on.note}</p>}
      {read && "error" in read && <Problem>{read.error}</Problem>}
      {panel.error && <Problem>{panel.error}</Problem>}
      {foot && <div className="kd-reviews-foot">{foot}</div>}
    </>
  );
}

const Problem = ({ children }: { children: ReactNode }) => (
  <p className="kd-pulls-error" role="alert">
    {children}
  </p>
);

/** Calls that follow each other share their lines, as a turn's receipt has them. */
function together(items: readonly Item[]): (Extract<Item, { text: string }> | { key: string; calls: ToolCall[] })[] {
  const all: ReturnType<typeof together> = [];
  for (const item of items) {
    const last = all.at(-1);
    if (item.kind !== "call") all.push(item);
    else if (last && "calls" in last) last.calls.push(item.call);
    else all.push({ key: item.key, calls: [item.call] });
  }
  return all;
}

/** `Read stripe.ts, retry.test.ts`, or a group's line where it doesn't come down to names. */
const stepOf = ({ kind, head, names, aside }: Group) => {
  if (!names) return head;
  return kind === "read" && !aside ? `Read ${names}` : `${head}: ${names}`;
};

/** What Claude wrote and did, in order, with what you wrote to it meanwhile where it read that. */
const saidIn = ({ rest, info }: AskedTurnProps["turn"]) => {
  const yours = rest.flatMap((m, i) => (m.role === "user" ? [i] : []));
  return [-1, ...yours].map((at, i) => ({
    yours: rest[at],
    items: together(turnParts(rest.slice(at + 1, yours[i]), info?.error).inOrder),
  }));
};

/** One turn of a run: the command, then what Claude wrote and did, in order (board RV-running). */
function RunTurn({ turn, live, waits }: AskedTurnProps) {
  const now = useNow(live);
  const [results, outputs] = [toolResults(turn.rest), toolOutputs(turn.rest)];
  const outcome = (c: ToolCall) => outcomeOf(c, toolStatus(c, results, live), outputs.get(c.id) ?? "");
  return (
    <li>
      {turn.user && <p className="kd-reviews-said">{textOf(turn.user)}</p>}
      {saidIn(turn).map(({ yours, items }) => (
        <Fragment key={yours?.id ?? "command"}>
          {yours && <p className="kd-reviews-said">{textOf(yours)}</p>}
          {items.map((item) => {
            if (!("calls" in item))
              return item.kind !== "thinking" && <ReplyMarkdown key={item.key} source={item.text} />;
            return receiptGroups(item.calls, outcome).map((g) => (
              <p key={`${item.key} ${g.kind}`} className="kd-reviews-step">
                {stepOf(g)}
              </p>
            ));
          })}
        </Fragment>
      ))}
      {live && !waits && (
        <p className="kd-reviews-step" role="status">
          <Spark size={14} spinner="working" />
          {phaseOf(turn.rest, results, 0)}
          {turn.info && ` · ${lasting(now - turn.info.startedAt)}`}
        </p>
      )}
      {turn.info?.error !== undefined && <Problem>Claude couldn't go on: {turn.info.error}</Problem>}
    </li>
  );
}

/** Under a turn that is over, while what it started works on, such as helpers, whose word Claude then goes on after. */
function GoesOn({ tasks, now }: { tasks: Run["goesOn"]; now: number }) {
  return (
    <p className="kd-reviews-step" role="status">
      <Spark size={14} spinner="working" />
      {tasksWords(tasks)} · {lasting(now - startedFirst(tasks))}
    </p>
  );
}

/** Whether what it waits for is a card, which you answer here. A surface is answered in its session. */
const asksHere = (run: Run) => run.state === "waits" && run.claude.getSnapshot().state.cards.length > 0;

function RunView({ panel, run, chat }: { panel: Panel; run: Run; chat: ReactNode }) {
  return (
    <>
      <header className="kd-reviews-head">
        <Button variant="quiet" onClick={panel.back}>
          ‹ Reviews
        </Button>
        <b>{run.skill}</b>
        {run.state === "works" || asksHere(run) ? (
          <Button variant="quiet" onClick={() => run.claude.send({ type: "interrupt" })}>
            Stop
          </Button>
        ) : (
          <Button variant="quiet" onClick={() => panel.openSession(run)}>
            Open the session
          </Button>
        )}
      </header>
      {!run.isRunning && (
        <p className="kd-pulls-note">
          {run.error ? `Its session stopped: ${run.error}` : "Its session stopped."} Open the session to start it again.
        </p>
      )}
      <div className="kd-reviews-chat">{chat}</div>
    </>
  );
}

type Asked = ComponentProps<typeof AskBox>;

/** The chat of a run, which asks you in it what it may do. */
function RunChat(
  props: { run: Run; panel: Panel; now: number; hasFocus: boolean } & Omit<Asked, "claude" | "stopped">,
) {
  const { run, panel, now, hasFocus, ...ask } = props;
  const openSession = () => panel.openSession(run);
  return (
    <AskBox
      {...ask}
      claude={run.claude}
      stopped={!run.isRunning}
      skill={run.skill}
      asks={useRunAsks({ run, written: ask.question.text, hasFocus, openSession })}
      after={run.goesOn.length > 0 && <GoesOn tasks={run.goesOn} now={now} />}
      Turn={RunTurn}
    />
  );
}

/** `children`, with the panel beside it while it is open, or over it where there is no room. */
export function SkillsBeside(props: {
  panel: Panel;
  on: On;
  now: number;
  onClosed: () => void;
  /** Goes to a line that the chat of a run names. */
  onGo: Asked["onGo"];
  changed: Asked["changed"];
  /** What goes to the box of the run you follow. */
  shortcut?: Asked["shortcut"];
  /** Under the skills. */
  foot?: ReactNode;
  children: ReactNode;
}) {
  const { panel, on, now, onClosed, onGo, changed, shortcut, foot, children } = props;
  const { followed: run, question } = panel;
  const [hasFocus, setFocus] = useState(false);
  const chat = run && (
    <RunChat
      {...{ run, panel, now, hasFocus, question, changed, shortcut }}
      key={run.id}
      // What a link in the chat leads to would open under the panel where that lies over it.
      onGo={(...to) => {
        onGo(...to);
        panel.makeWay();
      }}
    />
  );
  return (
    <WithSidePanel
      panel={REVIEWS}
      className="kd-reviews-beside"
      aside={panel.isShown && <ReviewsPanel {...{ panel, on, now, onClosed }} onFocus={setFocus} chat={chat || foot} />}
    >
      <div className="kd-reviews-main" inert={panel.isOver}>
        {children}
      </div>
    </WithSidePanel>
  );
}

/** The tab that shows of a pull request, with its panel. */
export function ReviewsBeside(props: {
  panel: ReturnType<typeof useReviewsPanel>;
  pull: InboxPull;
  now: number;
  onClosed: () => void;
  /** Ask Claude, whose box the panel holds while it is open. */
  ask: Omit<Asked, "skill" | "Turn" | "placeholder" | "onCommand">;
  children: ReactNode;
}) {
  const { panel, pull, ask, ...rest } = props;
  const folder = panel.read && "skills" in panel.read ? panel.read.skills.folder : null;
  const onGo: typeof ask.onGo = (...to) => {
    ask.onGo(...to);
    panel.makeWay();
  };
  return (
    <SkillsBeside
      {...rest}
      {...{ panel, onGo: ask.onGo, changed: ask.changed }}
      on={{
        label: `Reviews of ${numberOf(pull)}`,
        from: pull.repository,
        over: pull.firstRead && <FirstReadRow read={pull.firstRead} onSee={panel.seeSuggestions} />,
        none: noneOf(panel, pull),
        note: folder && `Runs as a session of its own in ${shortPath(folder)}. MoonVane posts none of it.`,
      }}
      foot={
        <AskBox
          {...{ ...ask, onGo }}
          placeholder={`Ask about ${numberOf(pull)}, or / for a skill and its flags`}
          onCommand={panel.command}
        />
      }
    />
  );
}

/** The keys of the panel, before the review around it hears them. */
function onPanelKey(panel: Panel, e: KeyboardEvent) {
  // On a card that waits it is never the review's, whose Approve or Post it would be.
  if (panel.followed && asksHere(panel.followed) && e.key === "Enter" && (e.metaKey || e.ctrlKey))
    return e.stopPropagation();
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  // ⇥ goes over what is in here, not to the review's next tab.
  if (e.key === "Tab") return e.stopPropagation();
  if (e.shiftKey || (e.target as Element).closest(FIELDS)) return;
  const first = panel.followed === null && e.target === e.currentTarget ? panel.first : undefined;
  const act = { Escape: panel.close, Enter: first && (() => void panel.start(first, "")) }[e.key];
  if (!act || e.repeat) return;
  e.preventDefault();
  e.stopPropagation();
  act();
}

function ReviewsPanel(props: {
  panel: Panel;
  on: On;
  now: number;
  /** What stands under the skills, or the chat of the run you follow. */
  chat: ReactNode;
  /** Gives the review the focus as the panel closes, whose own goes with it. */
  onClosed: () => void;
  onFocus: (isIn: boolean) => void;
}) {
  const { panel, on, now, chat, onClosed, onFocus } = props;
  const self = useRef<HTMLElement>(null);
  const isLost = () => document.activeElement === document.body;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it opens and closes.
  useEffect(() => {
    self.current?.focus({ preventScroll: true });
    return () => {
      if (isLost()) onClosed();
    };
  }, []);
  // The button that went to another view went away with the focus.
  useEffect(() => {
    if (isLost()) self.current?.focus({ preventScroll: true });
  });
  return (
    <aside
      ref={self}
      className="kd-reviews"
      aria-label={on.label}
      tabIndex={-1}
      onKeyDown={(e) => onPanelKey(panel, e)}
      onFocus={() => onFocus(true)}
      onBlur={(e) => onFocus(e.currentTarget.contains(e.relatedTarget))}
    >
      {panel.followed ? (
        <RunView panel={panel} run={panel.followed} chat={chat} />
      ) : (
        <SkillsList {...{ panel, on, now }} foot={chat} />
      )}
    </aside>
  );
}
