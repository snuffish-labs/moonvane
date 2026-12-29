// Rewinding when files have changed since the message (board CT-rewind-asks): which of them go back with the conversation.

import type { UIMessage } from "@tanstack/ai";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FileSince, FilesSince } from "../../shared/rewind-files.js";
import { Button } from "../../ui/components/Button.js";
import { FileCounts } from "../../ui/components/FileCounts.js";
import { errorText } from "../error-text.js";
import { useAskFocus, useAskKeys } from "./ask-keys.js";
import { fileNames } from "./turn-steps.js";
import "../session/archive-ask.css";
import "./rewind-files.css";

/** What Rewind asks main about the files of a session's folder. */
export type RewindFiles = {
  /** Null when MoonVane doesn't have the folder from that message. */
  since: (message: UIMessage) => Promise<FilesSince | null>;
  putBack: (message: UIMessage, paths: string[], seen: string) => Promise<void>;
};

const LIST = new Intl.ListFormat("en", { type: "conjunction" });

/** Who else changed a file, so that putting it back would undo their work too; null when only this session did. */
function whoElse({ outside, editors }: FileSince): string | null {
  if (editors && editors.others.length > 0) return `${LIST.format(editors.others)} changed it`;
  return outside ? "You or a command changed it" : null;
}

const KIND = { added: "new", deleted: "deleted", renamed: "renamed", modified: null } as const;

function FileRow(props: { file: FileSince; name: string; on: boolean; disabled: boolean; onToggle: () => void }) {
  const { file, name, on, disabled, onToggle } = props;
  const kind = KIND[file.status] ?? (file.binary ? "changed" : null);
  return (
    <label title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={onToggle} />
      <span className="kd-rewind-name">{name}</span>
      <span className="kd-rewind-what">{kind ?? <FileCounts adds={file.added} dels={file.removed} />}</span>
      <span>{whoElse(file)}</span>
    </label>
  );
}

function RewindAsk(props: {
  /** Null when what changed couldn't be read, and `trouble` says why. */
  since: FilesSince | null;
  trouble: string | null;
  going: boolean;
  /** The window's keys act on this chat. */
  keys: boolean;
  onPutBack: (paths: string[], seen: string, names: string[]) => void;
  onOnlyTalk: () => void;
  onCancel: () => void;
}) {
  const { since, trouble, going, keys, onPutBack, onOnlyTalk, onCancel } = props;
  const files = since?.files ?? [];
  const [off, setOff] = useState(() => new Set(files.filter(whoElse).map((f) => f.path)));
  const box = useAskFocus();
  const back = files.filter((f) => !off.has(f.path));
  const nameOf = fileNames(files.map((f) => f.path));
  const putBack = () => {
    if (since && back.length > 0)
      onPutBack(
        back.flatMap((f) => (f.oldPath ? [f.path, f.oldPath] : [f.path])),
        since.seen,
        back.map((f) => nameOf(f.path)),
      );
  };
  const toggle = (path: string) =>
    setOff((was) => {
      const next = new Set(was);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  useAskKeys(keys && !going, { Enter: since ? putBack : onOnlyTalk, e: onOnlyTalk, Escape: onCancel });
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset draws a border and a legend of its own.
    <div className="kd-archive-ask kd-rewind-ask" role="group" aria-label="Rewind to here" tabIndex={-1} ref={box}>
      <p role="status">
        {since ? (
          <>
            <strong>Put the files back too?</strong> {files.length} {files.length === 1 ? "has" : "have"} changed since
            this message.
          </>
        ) : (
          <>
            <strong>Rewind without the files?</strong> MoonVane couldn't read what changed since this message.
          </>
        )}
      </p>
      {trouble !== null && (
        <p role="alert" className="kd-rewind-trouble">
          {trouble}
        </p>
      )}
      {files.length > 0 && (
        <div className="kd-rewind-files">
          {files.map((f) => (
            <FileRow
              key={f.path}
              file={f}
              name={nameOf(f.path)}
              on={!off.has(f.path)}
              disabled={going}
              onToggle={() => toggle(f.path)}
            />
          ))}
        </div>
      )}
      <div className="kd-archive-ask-actions">
        {since && (
          <Button variant="primary" kbd="↵" disabled={going || back.length === 0} onClick={putBack}>
            Rewind and put {back.length || "files"} back
          </Button>
        )}
        <Button variant={since ? "secondary" : "primary"} kbd={since ? "E" : "↵"} disabled={going} onClick={onOnlyTalk}>
          Rewind only the conversation
        </Button>
        <Button variant="quiet" kbd="Esc" disabled={going} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

type Asked = { message: UIMessage; since: FilesSince | null; trouble: string | null };

/**
 * Rewinding to one of your messages: at once when no file changed since, or when MoonVane doesn't know, and else once
 * you have said which files go back. `held`: nothing can be asked now, so a question goes for good.
 */
export function useRewinding(props: {
  /** `names`: the files that went back with it. */
  onRewind: ((message: UIMessage, names?: readonly string[]) => void) | undefined;
  files: RewindFiles | undefined;
  held: boolean;
  keys: boolean;
}) {
  const { onRewind, files, held, keys } = props;
  const [asked, setAsked] = useState<Asked | null>(null);
  const [going, setGoing] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  /** The press that is being answered: a newer one, or a turn that starts, puts it aside. */
  const press = useRef<object | null>(null);

  const read = useCallback(async (message: UIMessage, trouble: string | null) => {
    const mine = {};
    press.current = mine;
    const answer = await latest.current.files
      ?.since(message)
      .then((since) => ({ since, trouble }))
      .catch((err: unknown) => ({ since: null, trouble: trouble ?? errorText(err) }));
    if (press.current !== mine) return;
    press.current = null;
    if (answer && (answer.trouble !== null || (answer.since && answer.since.files.length > 0)))
      setAsked({ message, ...answer });
    else {
      setAsked(null);
      latest.current.onRewind?.(message);
    }
  }, []);
  // The same on each render, so the older rows aren't drawn again.
  const rewind = useCallback(
    (message: UIMessage) => {
      if (latest.current.files) void read(message, null);
      else latest.current.onRewind?.(message);
    },
    [read],
  );

  useEffect(() => {
    if (!held) return;
    press.current = null;
    setAsked(null);
  }, [held]);

  const only = (message: UIMessage) => {
    setAsked(null);
    onRewind?.(message);
  };
  const putBack = async ({ message }: Asked, paths: string[], seen: string, names: string[]) => {
    setGoing(true);
    try {
      await files?.putBack(message, paths, seen);
      setAsked(null);
      // A turn may have started while git worked: the files are back, and the conversation can't be rewound now.
      latest.current.onRewind?.(message, names);
    } catch (err) {
      // What it lists may be out of date, which is the usual reason.
      await read(message, errorText(err));
    } finally {
      setGoing(false);
    }
  };
  const on = held ? null : asked;
  return {
    rewind: onRewind && rewind,
    asked: on?.message.id ?? null,
    question: on && (
      <RewindAsk
        key={`${on.message.id} ${on.since?.seen}`}
        since={on.since}
        trouble={on.trouble}
        going={going}
        keys={keys}
        onPutBack={(...its) => void putBack(on, ...its)}
        onOnlyTalk={() => only(on.message)}
        onCancel={() => setAsked(null)}
      />
    ),
  };
}
