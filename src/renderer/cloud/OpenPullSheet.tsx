// Open a pull request… on a cloud session (plan CA4, board CL-azure-open): Claude drafts it as the sheet opens, you
// edit it or tell Claude what to change, and nothing is sent before you press Open pull request.

import { useEffect, useRef, useState } from "react";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import { type PullText, TITLE_MAX } from "../../shared/cloud-pull-text.js";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { isTooLong, PullDescription } from "../markdown/PullDescription.js";
import { AskClaude } from "../new-plan/AskClaude.js";
import { SendFrame } from "../parts/SendFrame.js";
import { counted } from "../window/sessions.js";
import "../devops/item/edit.css";
import "../devops/item/reply.css";
import "./open-pull.css";

type Written = {
  text: PullText;
  /** The commit Claude read for it. */
  sha: string;
  /** Claude's draft as it came, one that was changed since, or words Claude had no part in. */
  by: "claude" | "both" | "you";
};

/** What each session's sheet held when it closed, so opening it again loses no words and spends no usage. */
const kept = new Map<string, Written>();
/** The first drafts on their way, by session and commit: a sheet closed and opened again waits for the same one. */
const coming = new Map<string, Promise<PullText>>();

function firstDraft(id: string, sha: string): Promise<PullText> {
  const key = `${id} ${sha}`;
  const there = coming.get(key);
  if (there !== undefined) return there;
  const asked = bridge().cloud.draftPull(id, null);
  coming.set(key, asked);
  const over = () => coming.delete(key);
  asked.then(over, over);
  return asked;
}

const EMPTY: PullText = { title: "", description: "" };

type Claude =
  | { state: "drafting" | "changing" | "still" }
  | { state: "failed"; what: "drafting" | "changing"; why: string }
  /** It changed the text as you asked; `before` is what Undo brings back. */
  | { state: "changed"; before: Written };

/** The words in the sheet, and what Claude does with them. */
function usePullText(session: CloudRow, sha: string) {
  const { id } = session;
  const [written, setWritten] = useState<Written | null>(() => {
    const was = kept.get(id);
    // A draft you left as it was is written again once there is a newer commit; your own words stay.
    return was && (was.by !== "claude" || was.sha === sha) ? was : null;
  });
  const [claude, setClaude] = useState<Claude>({ state: written ? "still" : "drafting" });
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const write = (next: Written) => {
    kept.set(id, next);
    setWritten(next);
  };
  const drafting = claude.state === "drafting";
  useEffect(() => {
    if (!drafting) return;
    let current = true;
    const before = kept.get(id);
    firstDraft(id, sha).then(
      (text) => {
        const next: Written = { text, sha, by: "claude" };
        // Kept also when the sheet was closed meanwhile, unless it was opened again and holds something newer.
        if (current || kept.get(id) === before) kept.set(id, next);
        if (!current) return;
        setWritten(next);
        setClaude({ state: "still" });
      },
      (err: unknown) => current && setClaude({ state: "failed", what: "drafting", why: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [id, sha, drafting]);
  const text = written?.text ?? EMPTY;
  return {
    text,
    written,
    claude,
    edit: (part: Partial<PullText>) => {
      const by = written && written.by !== "you" ? "both" : "you";
      write({ text: { ...text, ...part }, sha: written?.sha ?? sha, by });
      // Undo and Try again would take what you typed since with them.
      if (claude.state !== "still") setClaude({ state: "still" });
    },
    draft: () => setClaude({ state: "drafting" }),
    change: async (asked: string): Promise<boolean> => {
      const before = written ?? { text, sha, by: "you" as const };
      setClaude({ state: "changing" });
      try {
        const next = await bridge().cloud.draftPull(id, { ...text, asked });
        if (!shown.current) return false;
        write({ text: next, sha, by: "both" });
        setClaude({ state: "changed", before });
        return true;
      } catch (err) {
        setClaude({ state: "failed", what: "changing", why: errorText(err) });
        return false;
      }
    },
    undo: (before: Written) => {
      write(before);
      setClaude({ state: "still" });
    },
  };
}

type Words = ReturnType<typeof usePullText>;

/** The line over the fields: whose words they are, and what Claude is doing. */
function ClaudeLine({ words, session, sha }: { words: Words; session: CloudRow; sha: string }) {
  const { claude, written } = words;
  if (claude.state === "failed")
    return (
      <div className="kd-open-pull-by">
        <p className="kd-write-by" data-failed="" role="alert">
          Claude couldn’t {claude.what === "drafting" ? "draft it" : "change it"}: {claude.why}
        </p>
        {claude.what === "drafting" && (
          <Button variant="quiet" onClick={words.draft}>
            Try again
          </Button>
        )}
      </div>
    );
  const working = claude.state === "drafting" || claude.state === "changing";
  const commits = session.pushed?.ahead?.commits;
  const from = commits ? `the ${counted(commits, "commit")} and what they change` : "the commits and what they change";
  const says = () => {
    if (claude.state === "drafting") return `Claude is drafting it from ${from}…`;
    if (claude.state === "changing") return "Claude is changing it…";
    if (claude.state === "changed") return "Claude changed it as you asked. Only you see it.";
    if (written?.by === "you") return "Your own words. Only you see them.";
    if (written && written.sha !== sha) return "Written before the newest commit. Only you see it.";
    if (written?.by === "both") return "Claude’s draft, with your changes. Only you see it.";
    return `Claude’s draft, from ${from}. Only you see it.`;
  };
  return (
    <div className="kd-open-pull-by">
      <p className="kd-write-by" role="status">
        <Spark size={12} spinner={working ? "working" : "none"} />
        {says()}
      </p>
      {claude.state === "changed" && (
        <Button variant="quiet" onClick={() => words.undo(claude.before)}>
          Undo the change
        </Button>
      )}
    </div>
  );
}

export function OpenPullSheet(props: { session: CloudRow; sha: string; onClose: () => void }) {
  const { session } = props;
  // The commit as the sheet opened: a push meanwhile doesn't write over what you read.
  const [sha] = useState(props.sha);
  const words = usePullText(session, sha);
  const { text, claude } = words;
  const [asked, setAsked] = useState("");
  const [sending, setSending] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const waits = claude.state === "drafting" || claude.state === "changing";
  const locked = waits || sending;
  const send = async () => {
    setSending(true);
    setWrong(null);
    try {
      await bridge().cloud.openPull(session.id, text);
      kept.delete(session.id);
      props.onClose();
    } catch (err) {
      setWrong(errorText(err));
      setSending(false);
    }
  };
  return (
    <SendFrame
      title="Open a pull request"
      wrong={wrong === null ? null : { head: "Opening the pull request didn’t finish.", why: wrong }}
      busy={sending}
      // Claude opened one itself meanwhile.
      over={wrong !== null && session.pull !== null}
      note="Opens as a draft on Azure DevOps, as you."
      send={sending ? "Opening…" : "Open pull request"}
      disabled={waits || text.title.trim() === "" || isTooLong(text.description, "azure")}
      onSend={() => void send()}
      onClose={props.onClose}
    >
      <ClaudeLine words={words} session={session} sha={sha} />
      <dl className="kd-send-facts kd-open-pull">
        <dt>Title</dt>
        <dd>
          <input
            className="kd-edit-field"
            aria-label="Title"
            maxLength={TITLE_MAX}
            readOnly={locked}
            value={text.title}
            onChange={(e) => words.edit({ title: e.target.value })}
          />
        </dd>
        <dt>Description</dt>
        <dd>
          <PullDescription
            host="azure"
            value={text.description}
            onChange={(description) => words.edit({ description })}
            disabled={locked}
          />
        </dd>
        <dt>Branches</dt>
        <dd>
          {session.branch} into {session.from}
        </dd>
        <dd className="kd-open-pull-ask">
          <AskClaude
            box={null}
            words={asked}
            setWords={setAsked}
            label="Ask Claude to change it"
            act="Change it"
            disabled={locked}
            onAsk={() => void words.change(asked).then((done) => done && setAsked(""))}
          />
        </dd>
      </dl>
    </SendFrame>
  );
}
