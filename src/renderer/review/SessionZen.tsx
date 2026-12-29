// What stands under a session's changes in zen mode (plan ZS2, boards ZS-change and ZS-end): the way on with Revert at its
// end, then the page that sends your review to Claude.

import type { Hunk } from "@moonvane/core";
import { useState } from "react";
import type { SessionDiff } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import type { KeyHint } from "../../ui/components/KeysFooter.js";
import type { Chips } from "../bound-keys.js";
import { modKey } from "../keys.js";
import { type DraftComment, lastLine, type Verdict } from "./comments.js";
import { RevertHunk, type Reverting } from "./FileDiffView.js";
import { viewedOf } from "./shell.js";
import type { Viewed } from "./viewed.js";
import { whoseOf } from "./whose.js";
import { ZenEndPage } from "./ZenEndPage.js";
import { ZenNext } from "./ZenStage.js";
import type { useZen } from "./zen.js";
import { endRows } from "./zen-end.js";

type Zen = ReturnType<typeof useZen>;

const draftWords = (n: number) =>
  n === 0
    ? "You have no comments for Claude."
    : n === 1
      ? "One comment is ready to send to Claude."
      : `${n} comments are ready to send to Claude.`;

export function SessionZenBelow(props: {
  zen: Pick<Zen, "on" | "atEnd" | "alone" | "stops" | "index" | "file" | "isRead" | "onNext" | "onGo">;
  files: readonly SessionDiff[];
  drafts: readonly DraftComment[];
  /** A comment is being written, at this change or another. */
  writing: boolean;
  /** What to finish before the change's lines may move: a comment, or an edit. */
  first: string | undefined;
  viewed: Viewed;
  revert: (path: string, hunk: Hunk) => Promise<void>;
  nothingToSend: Record<Verdict, boolean>;
  onFinish: (verdict: Verdict) => void;
  mac: boolean;
}) {
  const { zen, files, drafts, writing, first, revert, viewed, nothingToSend, onFinish, mac } = props;
  // Here, so that one being taken back is still so when you go to another and come back.
  const [reverting, setReverting] = useState<Reverting>(null);
  if (!zen.on) return null;
  if (!zen.atEnd) {
    const { file } = zen;
    const stop = zen.stops[zen.index];
    const hunk = stop && file?.hunks[stop.hunk];
    return (
      <ZenNext {...zen} files={files}>
        {hunk && whoseOf(file) !== "others" && (
          <RevertHunk
            {...{ hunk, reverting }}
            onChange={setReverting}
            revert={(h) => revert(file.path, h)}
            waits={first}
            alone
          />
        )}
      </ZenNext>
    );
  }
  const rows = endRows(zen.stops, files, {
    // A comment on several lines stands under the last of them.
    drafts: drafts.map(({ path, removed, ...d }) => ({ path, removed, line: lastLine(d) })),
    waiting: [],
    discarded: [],
    isRead: zen.isRead,
  });
  const { seen, all } = viewedOf(files, viewed);
  const some = drafts.length > 0;
  return (
    <ZenEndPage
      rows={rows}
      alone={zen.alone}
      says={
        writing ? `${draftWords(drafts.length)} The one you are writing isn't added yet.` : draftWords(drafts.length)
      }
      onGo={zen.onGo}
    >
      {some && (
        <Button variant="primary" kbd={modKey(mac, "↵", true)} onClick={() => onFinish("changes")}>
          Request changes · {drafts.length}
        </Button>
      )}
      <Button
        variant={some ? "secondary" : "primary"}
        kbd={modKey(mac, "↵")}
        disabled={nothingToSend.approve}
        onClick={() => onFinish("approve")}
      >
        Approve
      </Button>
      <span>
        {seen} of {all} {all === 1 ? "file" : "files"} viewed
      </span>
    </ZenEndPage>
  );
}

/** The keys the foot lists in zen mode: a change's, or the end's. Null out of it, and while code is selected. */
export function sessionZenHints(
  chips: Chips,
  mac: boolean,
  zen: Pick<Zen, "on" | "atEnd">,
  selecting: boolean,
  asks: boolean,
  drafts: number,
): KeyHint[] | null {
  if (!zen.on || selecting) return null;
  if (zen.atEnd)
    return [
      [["K"], "back"],
      [[modKey(mac, "↵")], "approve"],
      ...(drafts > 0 ? [[[modKey(mac, "↵", true)], "request changes"] satisfies KeyHint] : []),
    ];
  return [
    [["J"], "next"],
    [["K"], "back"],
    [[chips("review.comment")], "comment"],
    ...(asks ? [[[chips("session.message")], "ask Claude"] satisfies KeyHint] : []),
  ];
}
