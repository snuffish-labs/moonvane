// Opens the file tree's boards in the real reviews, for the tests of what the list does.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { PullsView } from "../../../src/renderer/pulls/PullsView.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { orchard } from "../../visual/file-tree-data.js";

const refused = () => Promise.reject(new Error("This isn't part of this test"));
const nothing = () => Promise.resolve([]);
/** The boards' files, but for those no test here reads, and the top of each one's diff: jsdom takes long over the rest. */
const diffs = orchard.diffs
  .filter((f) => /Domain\/|Harvests\/|rooms\/|Clock|CHANGELOG|package-lock/.test(f.path))
  .map((f) => ({ ...f, hunks: f.hunks.slice(0, 1).map((h) => ({ ...h, lines: h.lines.slice(0, 8) })) }));
export const [pull] = orchard.inbox.state === "synced" ? orchard.inbox.pulls : [];

/** Opens the review; `generated` names the chapter Claude put the lock file in. The answer hands a pull request another read. */
export async function open(kind: "session" | "pull", { generated }: { generated?: string } = {}) {
  let again = (_read: InboxPull["firstRead"]) => {};
  if (kind === "session") {
    const diff = () => Promise.resolve(diffs);
    render(
      <ReviewView
        {...{ diff, lines: nothing, revert: refused, open: refused, reviewed: refused, send: () => undefined }}
        sessionId="mark"
      />,
    );
  } else {
    const yours = { fix: refused, reply: refused, fixState: refused, push: refused, bringIn: refused };
    const view = (one: InboxPull) => (
      <PullsView
        inbox={{ state: "synced", at: "2026-12-23T12:00:00Z", pulls: [one], failures: [], error: null }}
        now={Date.parse("2026-12-23T12:00:00Z")}
        {...{ merge: refused, startStep: () => undefined, starting: [], post: refused, pushRead: refused }}
        {...{ onMergeFailed: () => undefined, onReviewing: () => undefined, onOpened: () => undefined }}
        {...{ onSignIn: () => undefined, onSyncNow: () => undefined, open: null }}
        {...{ iterations: nothing, lines: nothing, threads: nothing, diff: () => Promise.resolve(diffs) }}
        yours={{
          ...yours,
          ...{ askReReview: refused, suggest: refused, ringOf: () => null, seen: () => Promise.resolve() },
          ...{ read: () => Promise.resolve(), onOpenSession: () => undefined },
        }}
      />
    );
    if (!pull) throw new Error("The boards' example has no pull request");
    const shown = structuredClone(pull);
    const chapters = shown.firstRead?.state === "read" ? shown.firstRead.read.chapters : null;
    chapters?.find((c) => c.title === generated)?.paths.push("web/package-lock.json");
    const { rerender } = render(view(shown));
    again = (read) => rerender(view({ ...pull, firstRead: read }));
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
  }
  await screen.findByRole("navigation", { name: "Changed files" });
  return again;
}

export const list = () => within(screen.getByRole("navigation", { name: "Changed files" }));

/** Scrolls the diffs so the file is at their top. jsdom lays nothing out: here each file is 1000 tall, the diffs 600. */
export function readTo(name: string) {
  const pane = screen.getByRole("region", { name: "Diffs" });
  const articles = [...pane.querySelectorAll<HTMLElement>(".kd-review-file")];
  pane.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
  for (const [i, el] of articles.entries())
    el.getBoundingClientRect = () => new DOMRect(0, i * 1000 - pane.scrollTop, 800, 1000);
  pane.scrollTop = 1000 * articles.findIndex((el) => el.getAttribute("aria-label")?.endsWith(`/${name}`));
  fireEvent.scroll(pane);
}
