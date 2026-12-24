// A coordinator's Rules (plan CO7, board CO-rules): what it may decide without you and what it never may. The words and
// the standing rules come from main, which holds the coordinator to them; only this page adds and removes a rule.

import { type FormEvent, type ReactNode, type Ref, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { MoonVaneBridge } from "../../shared/ipc.js";
import type { Rules, StandingRule, WordOfYours } from "../../shared/rules.js";
import { Button } from "../../ui/components/Button.js";
import { useSingleKey } from "../chat/answer-key.js";
import { useOwnModel } from "../chat/Proposal.js";
import { clock, clockTime } from "../clock.js";
import { MODELS, MODES } from "../home/choices.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { menuLabel } from "../session-menu/SessionMenu.js";
import { Badge } from "../surface/Badge.js";
import { RowWords } from "../surface/primitives.js";
import { Empty, Problem } from "../surface/States.js";
import { errorText } from "../window/actions.js";
import { folderName, shortPath } from "../window/sessions.js";
import { Card } from "./Card.js";
import "./rules.css";

/** The coordinator has no tool for any of these. What its sessions send is held by their permission mode alone. */
const ALWAYS_YOURS: { what: string; note?: string }[] = [
  { what: "Every approval and question card" },
  { what: "Trust for a folder, and a session's permission mode" },
  {
    what: "Push, merge, and anything sent to Azure DevOps or GitHub",
    note: "The coordinator can't. Its sessions ask you as their permission mode says.",
  },
];

/** `used once`, `used 3 times`; `never` for none. */
function usedWords(count: number, never: string): string {
  if (count === 0) return never;
  return count === 1 ? "used once" : `used ${count} times`;
}

/** What it may decide, now and after each change, or why that can't be read; null for neither yet. */
function useRules(source: MoonVaneBridge["rules"], id: string) {
  const [rules, setRules] = useState<Rules | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  useEffect(() => source.on(id, setRules, (err) => setUnread(errorText(err))), [source, id]);
  return { rules, unread };
}

function Row(props: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="kd-surf-row">
      <div className="kd-surf-row-main">
        <RowWords title={props.title} subtitle={props.subtitle} />
      </div>
      {props.children && <span className="kd-surf-row-beside">{props.children}</span>}
    </div>
  );
}

function Words({ words, now }: { words: readonly WordOfYours[]; now: number }) {
  return (
    <Card title="Your words for this work" note="end when it is done">
      {words.length === 0 && (
        <Empty icon="message-square">None yet. A word you give in the conversation shows up here.</Empty>
      )}
      {words.map(({ id, quote, saidAt, used, takenBack }) => (
        <Row key={id} title={`“${quote}”`} subtitle={`from your message at ${clockTime(saidAt, now)}`}>
          {takenBack ? <Badge tone="warn">taken back</Badge> : <Badge>{usedWords(used, "not used yet")}</Badge>}
        </Row>
      ))}
    </Card>
  );
}

/** The row in which you type a rule; `problem` is why it couldn't be saved. */
function NewRule(props: {
  field: Ref<HTMLInputElement>;
  draft: string;
  saving: boolean;
  problem: string | null;
  onDraft: (text: string) => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const { field, draft, saving, problem, onDraft, onSave, onDiscard } = props;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave();
  };
  return (
    <form className="kd-surf-row" onSubmit={submit}>
      <div className="kd-surf-row-main kd-surf-field">
        <input
          ref={field}
          type="text"
          className="kd-surf-input"
          aria-label="New standing rule"
          aria-invalid={problem !== null}
          placeholder="What it may do without asking, in one line"
          readOnly={saving}
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
        />
      </div>
      <span className="kd-surf-row-beside">
        <Button variant="quiet" onClick={onDiscard}>
          Discard
        </Button>
        <Button variant="primary" type="submit" kbd="↵">
          Save rule
        </Button>
      </span>
      {problem && (
        <p className="kd-sheet-error" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

function Standing(props: {
  rules: readonly StandingRule[];
  /** The repository's name. */
  repository: string;
  now: number;
  /** The rule you are typing; null for none. */
  draft: string | null;
  onDraft: (text: string | null) => void;
  onAdd: (text: string) => Promise<void>;
  onRemove: (rule: string) => Promise<void>;
}) {
  const { rules, repository, now, draft, onDraft, onAdd, onRemove } = props;
  const field = useRef<HTMLInputElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const open = useCallback(() => {
    flushSync(() => onDraft(draft ?? ""));
    field.current?.focus();
  }, [draft, onDraft]);
  useSingleKey(true, "a", open);
  const write = (text: string | null) => {
    setProblem(null);
    onDraft(text);
  };
  const close = () => {
    write(null);
    add.current?.focus();
  };
  const save = () => {
    if (saving) return;
    setSaving(true);
    onAdd(draft ?? "")
      .then(close, (err: unknown) => {
        setProblem(errorText(err));
        field.current?.focus();
      })
      .finally(() => setSaving(false));
  };
  const remove = ({ id, text }: StandingRule) => {
    setKept(null);
    // The button goes with its row. Another row's Remove would take a held ↵.
    add.current?.focus();
    onRemove(id).catch((err: unknown) => setKept(`“${text}” is still there: ${errorText(err)}`));
  };
  const today = (at: number) => clock(at, now).day === "";
  return (
    <>
      <Card title={`Standing rules for ${repository}`} note="stay until you remove them">
        {rules.length === 0 && draft === null && (
          <Empty icon="list">None yet. A rule you add here also holds for the work you give it later.</Empty>
        )}
        {rules.map((rule) => (
          <Row key={rule.id} title={rule.text}>
            <Badge>{usedWords(rule.usedAt.filter(today).length, "not used today")}</Badge>
            <Button variant="quiet" aria-label={`Remove “${rule.text}”`} onClick={() => remove(rule)}>
              Remove
            </Button>
          </Row>
        ))}
        {draft !== null && (
          <NewRule {...{ field, draft, saving, problem }} onDraft={write} onSave={save} onDiscard={close} />
        )}
      </Card>
      {kept && <Problem title="Couldn't remove a rule.">{kept}</Problem>}
      <div>
        <Button ref={add} variant="secondary" kbd="A" onClick={open}>
          Add a rule
        </Button>
      </div>
    </>
  );
}

/** What it runs on and where, and how its sessions start. */
function Itself({ coordinator }: { coordinator: SessionSnapshot }) {
  const { info, settings, usage } = coordinator;
  const { mode = null, model = null } = info.coordinator ?? {};
  const own = useOwnModel(model === null);
  const startsOn =
    model === null ? (own ?? "your default model") : (MODELS.find((m) => m.value === model)?.label ?? model);
  return (
    <Card title="Coordinator">
      {settings && (
        <Row title="Model">
          <Badge>{menuLabel(settings, usage.model, null)}</Badge>
        </Row>
      )}
      <Row title="Folders">
        <Badge>{shortPath(info.cwd)}</Badge>
      </Row>
      <Row title="Its sessions start in">
        <Badge>
          {MODES.find((m) => m.value === mode)?.label ?? "Default mode"} · {startsOn}
        </Badge>
      </Row>
      <Row title="Its tools" subtitle="sessions and notes · no files, no shell" />
    </Card>
  );
}

export function RulesPage(props: {
  /** The coordinator's session. */
  coordinator: SessionSnapshot;
  source: MoonVaneBridge["rules"];
  /** The rule you are typing; null for none. */
  draft: string | null;
  onDraft: (text: string | null) => void;
  now: number;
}) {
  const { coordinator, source, draft, onDraft, now } = props;
  const { id, cwd } = coordinator.info;
  const { rules, unread } = useRules(source, id);
  if (!rules && unread === null) return null;
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a tab's page takes focus, so the keys scroll it.
    <div className="kd-coordinator-page" role="tabpanel" aria-label="Rules" tabIndex={0}>
      <div className="kd-surf">
        <header>
          <h2 className="kd-surf-title">Rules</h2>
          <p className="kd-surf-meta">What it may decide without you, and what it never may</p>
        </header>
        {unread !== null && <Problem title="Couldn't read your words and rules.">{unread}</Problem>}
        {rules && (
          <>
            <Words words={rules.words} now={now} />
            <Standing
              rules={rules.standing}
              repository={folderName(cwd)}
              {...{ now, draft, onDraft }}
              onAdd={(text) => source.add(id, text)}
              onRemove={(rule) => source.remove(id, rule)}
            />
          </>
        )}
        <Card title="Always yours" note="no rule can change these">
          {ALWAYS_YOURS.map(({ what, note }) => (
            <Row key={what} title={what} subtitle={note} />
          ))}
        </Card>
        <Itself coordinator={coordinator} />
      </div>
    </div>
  );
}
