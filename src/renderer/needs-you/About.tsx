// The third part of a wide window (boards NY-wide-…): what the open entry is about, so that you can answer it without
// opening that first. Each part of it is read once its entry has stood open for a moment.

import type {
  Discussion,
  Inbox,
  InboxPull,
  NewComment,
  RichText as Text,
  WorkItemDetails,
  WorkItemKey,
} from "@moonvane/azure-devops/protocol";
import { referencesIn } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { isIssue } from "@moonvane/github/protocol";
import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { saidIn } from "../../shared/cards.js";
import type { ItemsBridge, PullsBridge } from "../../shared/ipc.js";
import { FileCounts } from "../../ui/components/FileCounts.js";
import { ReplyMarkdown } from "../chat/Markdown.js";
import { outsideGitHubCode } from "../devops/item/Mention.js";
import { linesOf, linksTo, RichText } from "../devops/item/RichText.js";
import { errorText } from "../error-text.js";
import type { Within } from "../linked.js";
import { ReadPicture } from "../parts/Picture.js";
import { numberOf } from "../pulls/host.js";
import type { SessionClient } from "../session/session-client.js";
import { onServer, shortPath } from "../window/sessions.js";
import { WrittenNumber, WrittenOn } from "../written.js";
import { around, aroundIn, type CodeLine } from "./around.js";
import { changedSoFar, ledHere } from "./led-here.js";
import type { Listed } from "./place.js";
import "./about.css";

/** Where it reads what an entry is about. */
export type AboutFrom = {
  /** Session `id` as the window has it; null once it is gone. */
  session: (id: string) => { info: SessionInfo; client: SessionClient } | null;
  inbox: Inbox;
  items: Pick<ItemsBridge, "known" | "read" | "picture">;
  pulls: Pick<PullsBridge, "diff" | "lines">;
};

/** How long an entry must stand open before what it is about is read, so that J and K don't read every one. */
const SETTLE_MS = 250;
/** How many of the comments before a mention show. */
const BEFORE = 3;
/** How many of the numbers in a mention are read for their titles. */
const NAMED = 5;

/** What `read` gives for `key`, once it has stood for a moment; what `known` has of it shows first. */
function useRead<T>(key: string, read: () => Promise<T>, known?: () => Promise<T | null>) {
  const [state, setState] = useState<{ got: T | null; error: string | null }>({ got: null, error: null });
  const ask = useRef({ read, known });
  ask.current = { read, known };
  // biome-ignore lint/correctness/useExhaustiveDependencies: another key is why it reads again.
  useEffect(() => {
    let current = true;
    setState({ got: null, error: null });
    const failed = (err: unknown) => current && setState((had) => ({ ...had, error: errorText(err) }));
    ask.current.known?.().then((got) => current && got && setState((had) => (had.got ? had : { ...had, got })), failed);
    const reading = setTimeout(
      () => ask.current.read().then((got) => current && setState({ got, error: null }), failed),
      SETTLE_MS,
    );
    return () => {
      current = false;
      clearTimeout(reading);
    };
  }, [key]);
  return state;
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

const Head = ({ title, under }: { title: string; under: readonly (string | null | undefined | false)[] }) => (
  <header>
    <h2>{title}</h2>
    <p>{under.filter(Boolean).join(" · ")}</p>
  </header>
);

/** What led a session here: what you asked last, what Claude said of it, and the files it changed. */
function SessionAbout({ name, info, client }: { name: string; info: SessionInfo; client: SessionClient }) {
  const { messages } = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const { asked, said } = ledHere(messages);
  const { rows, more } = changedSoFar(messages);
  return (
    <>
      <Head
        title={name}
        under={[info.server ? onServer(info.server, info.cwd) : shortPath(info.cwd), info.branch?.name]}
      />
      {(asked || said) && (
        <Part title="What led here">
          {asked && (
            <p className="kd-needs-about-asked">
              <b>{asked.by}</b> {asked.words}
            </p>
          )}
          {said && <ReplyMarkdown source={said} />}
        </Part>
      )}
      {rows.length > 0 && (
        <Part title="Changed so far">
          <ul className="kd-needs-about-files">
            {rows.map(({ key, label, lines }) => (
              <li key={key}>
                <span>{label}</span>
                {lines && <FileCounts adds={lines.added} dels={lines.removed} />}
              </li>
            ))}
            {more > 0 && <li>{more} more</li>}
          </ul>
        </Part>
      )}
    </>
  );
}

const readItem = ({ items }: AboutFrom, item: WorkItemKey) =>
  [
    `${item.organization}/${item.id}`,
    () => items.read(item),
    async () => (await items.known(item))?.item ?? null,
  ] as const;

function NamedTitle({ item, from }: { item: WorkItemKey; from: AboutFrom }) {
  const { got, error } = useRead<WorkItemDetails>(...readItem(from, item));
  if (got) return got.title;
  // On GitHub the number may be of a pull request that isn't in the inbox.
  const failed = isIssue(item) ? "Couldn't read it as an issue" : "Couldn't read it";
  return (
    error && (
      <span className="kd-needs-about-note">
        {failed}: {error}
      </span>
    )
  );
}

/** An item that a mention names by its number. On GitHub that may be a pull request, which shares its numbers. */
function Named({ item, from }: { item: WorkItemKey; from: AboutFrom }) {
  const { inbox } = from;
  const at = (p: InboxPull) => p.id === item.id && `${p.organization}/${p.repository}` === item.organization;
  const pull = isIssue(item) && inbox.state === "synced" ? inbox.pulls.find(at) : undefined;
  return (
    <li>
      <WrittenNumber sign="#" number={String(item.id)}>
        {`#${item.id}`}
      </WrittenNumber>{" "}
      {pull ? pull.title : <NamedTitle item={item} from={from} />}
    </li>
  );
}

/** What it says but for its code, where a number is nothing's. */
const outsideCode = ({ format, text }: Text): Text => ({
  format,
  text: format === "html" ? text.replace(/<(pre|code)\b[\s\S]*?<\/\1>/gi, " ") : outsideGitHubCode(text),
});

/** The numbers of the other items in what a mention says. */
export function namedIn(said: Text, { id: itself }: Pick<WorkItemKey, "id">): number[] {
  const numbers = linesOf(outsideCode(said)).flatMap((line) => referencesIn(line, []));
  const items = numbers.flatMap(({ sign, id }) => (sign === "#" && id !== itself ? [id] : []));
  return [...new Set(items)].slice(0, NAMED);
}

function Before({ mention: { comments, comment } }: { mention: Discussion }) {
  const all = comments.slice(
    0,
    comments.findIndex((c) => c.id === comment.id),
  );
  if (all.length === 0) return null;
  return (
    <Part title={all.length > BEFORE ? `Said before · the last ${BEFORE} of ${all.length}` : "Said before"}>
      <ul className="kd-needs-about-said">
        {all.slice(-BEFORE).map((c) => (
          <li key={c.id}>
            <b>{c.author.you ? "You" : c.author.name}</b>
            <RichText text={c.text} />
          </li>
        ))}
      </ul>
    </Part>
  );
}

function ItemAbout({ mention, from }: { mention: Discussion; from: AboutFrom }) {
  const { got, error } = useRead<WorkItemDetails>(...readItem(from, mention));
  const said = saidIn(mention);
  const { organization } = mention;
  const named = said ? namedIn(said, mention) : [];
  const { assigned } = got ?? {};
  return (
    <>
      <Head
        title={`#${mention.id} ${mention.title}`}
        under={[mention.type, got?.state, got && (assigned ? (assigned.you ? "you" : assigned.name) : "nobody has it")]}
      />
      {error && <p className="kd-needs-about-note">Couldn't read it: {error}</p>}
      {got?.description && (
        <Part title="What it says">
          <RichText text={got.description} />
        </Part>
      )}
      <Before mention={mention} />
      {named.length > 0 && (
        <Part title="Named here">
          <ul className="kd-needs-about-said">
            {named.map((id) => (
              <Named key={id} item={{ organization, id }} from={from} />
            ))}
          </ul>
        </Part>
      )}
    </>
  );
}

type PullRef = Pick<InboxPull, "organization" | "repositoryId" | "id">;

const isSame = (a: PullRef, b: PullRef) =>
  a.id === b.id && a.repositoryId === b.repositoryId && a.organization === b.organization;

/** How the pull request stands: `1 of 2 reviewers approved · checks passed · 5 threads open`. */
export function stands({ reviewers, checks, comments, conflicts }: InboxPull): string {
  const approved = reviewers.filter((r) => r.vote > 0).length;
  const parts = [
    reviewers.length === 0
      ? "nobody is asked to review"
      : `${approved} of ${reviewers.length} ${reviewers.length === 1 ? "reviewer" : "reviewers"} approved`,
    !("error" in checks) && checks.build !== "none" && `checks ${checks.build}`,
    "error" in comments ? null : `${comments.open || "no"} ${comments.open === 1 ? "thread" : "threads"} open`,
    conflicts && "conflicts with its target",
  ].filter(Boolean);
  return parts.join(" · ").replace(/^n/, "N");
}

/** A place in the changes that comments are on, once however many are on it. */
type Spot = { path: string; line: number; removed: boolean };

function spotsOf(comments: readonly NewComment[]): Spot[] {
  const spots = comments.flatMap(({ path, line, removed = false }) =>
    path === null || line === null ? [] : [{ path, line, removed }],
  );
  const key = (s: Spot) => `${s.removed}:${s.line}:${s.path}`;
  return [...new Map(spots.map((s) => [key(s), s])).values()];
}

/**
 * The lines a comment is on; one far from what changed is read out of the whole file. Null when the changes don't have
 * them: they are gone since, or are far from a change in the file as it was, which can't be read whole.
 */
async function linesAt(files: readonly FileDiff[], { path, line, removed }: Spot, from: AboutFrom) {
  const file = files.find((f) => f.path === path);
  if (!file) return null;
  const near = around(file, line, removed);
  return near || removed || !file.blob ? near : aroundIn(await from.pulls.lines(file.blob), line);
}

/** A spot with its lines, or with why they couldn't be read. */
type Found = { spot: Spot; lines: CodeLine[] | null; error?: string };

/** What stands in place of the lines. */
function missing({ spot, error }: Found): string {
  if (error !== undefined) return `Couldn't read the line: ${error}`;
  return spot.removed
    ? "The changes don't show this line of the file as it was."
    : "The line isn't in the pull request's changes any more.";
}

function Code({ found }: { found: Found }) {
  const { spot, lines } = found;
  const name = `${spot.path.split("/").at(-1)}, line ${spot.line}${spot.removed ? ", removed" : ""}`;
  return (
    <Part title={name}>
      {lines ? (
        <figure className="kd-needs-about-code" aria-label={name}>
          {lines.map(({ n, text, it }) => (
            <div key={n} className="kd-change-line" data-it={it || undefined}>
              <span className="kd-change-n">{n}</span>
              <span className="kd-change-text">{text}</span>
            </div>
          ))}
        </figure>
      ) : (
        <p className="kd-needs-about-note">{missing(found)}</p>
      )}
    </Part>
  );
}

/** The code that new comments are on. */
function Commented({ pull, spots, from }: { pull: InboxPull; spots: readonly Spot[]; from: AboutFrom }) {
  const { organization, repositoryId, id, head } = pull;
  const { got, error } = useRead(`${organization}/${repositoryId}/${id} ${head} ${JSON.stringify(spots)}`, async () => {
    const files = await from.pulls.diff({ organization, repositoryId, id });
    return Promise.all(
      spots.map((spot) =>
        linesAt(files, spot, from).then(
          (lines): Found => ({ spot, lines }),
          (err): Found => ({ spot, lines: null, error: errorText(err) }),
        ),
      ),
    );
  });
  if (error) return <p className="kd-needs-about-note">Couldn't read the lines they are on: {error}</p>;
  return got?.map((found) => (
    <Code key={`${found.spot.path}:${found.spot.line}:${found.spot.removed}`} found={found} />
  ));
}

function PullAbout(props: { pull: InboxPull; spots: readonly Spot[]; from: AboutFrom; children?: ReactNode }) {
  const { pull, spots, from, children } = props;
  return (
    <>
      <Head title={`${numberOf(pull)} ${pull.title}`} under={[pull.repository, `${pull.source} → ${pull.target}`]} />
      {spots.length > 0 && <Commented {...{ pull, spots, from }} />}
      {children}
      <Part title="Where it stands">
        <p>{stands(pull)}</p>
      </Part>
    </>
  );
}

/** A discussion's or a build's `organization` on GitHub is `owner/repository`, where a pull request's is the owner. */
const ownerOf = ({ organization }: { organization: string }) => organization.split("/")[0] ?? "";

/** The pull request an entry is on, with the lines its comments are on. */
function pullIn(item: Listed): { ref: PullRef; spots: readonly Spot[] } | null {
  if ("comments" in item) {
    const [first] = item.comments;
    return { ref: { ...first, id: first.pull }, spots: spotsOf(item.comments) };
  }
  if ("build" in item && item.build.pull !== null)
    return { ref: { ...item.build, organization: ownerOf(item.build), id: item.build.pull }, spots: [] };
  if ("mention" in item && item.mention.pull) {
    const { repositoryId = "", id } = item.mention;
    return { ref: { organization: ownerOf(item.mention), repositoryId, id }, spots: [] };
  }
  return null;
}

/** The session an entry waits in, or that has its pull request. */
function sessionIn(item: Listed): string | null {
  if ("sessionId" in item) return item.sessionId;
  if ("plan" in item) return item.plan.sessionId;
  if ("asked" in item) return item.asked.sessionId;
  return "push" in item ? item.push.sessionId : null;
}

const OnlyMention = ({ mention, children }: { mention: Discussion; children: ReactNode }) => (
  <>
    <Head title={`#${mention.id} ${mention.title}`} under={[mention.type, mention.organization]} />
    {children}
  </>
);

function bodyOf(item: Listed, from: AboutFrom, sessionName: (id: string) => string): ReactNode {
  const id = sessionIn(item);
  const session = id === null ? null : from.session(id);
  const { ref = "push" in item ? session?.info.pull : undefined, spots = [] } = pullIn(item) ?? {};
  if (ref) {
    const pull = from.inbox.state === "synced" && from.inbox.pulls.find((p) => isSame(p, ref));
    const before = "mention" in item && <Before mention={item.mention} />;
    if (pull) return <PullAbout {...{ pull, spots, from }}>{before}</PullAbout>;
    // You may be mentioned on a pull request that asks nothing else of you, which the inbox doesn't have.
    return "mention" in item && <OnlyMention mention={item.mention}>{before}</OnlyMention>;
  }
  if ("mention" in item) return <ItemAbout mention={item.mention} from={from} />;
  return session && id !== null && <SessionAbout name={sessionName(id)} {...session} />;
}

/** What a text in it is written on, for its links and numbers. */
function withinOf(item: Listed): Within | null {
  if (!("mention" in item)) return null;
  const { organization, repositoryId, pull, id } = item.mention;
  return pull && repositoryId ? { organization, repositoryId, id } : { organization };
}

/** `back`: the address of the link you came back to, which the entry itself may have. */
export function About(props: {
  item: Listed;
  back: string | null;
  sessionName: (id: string) => string;
  from: AboutFrom;
}) {
  const { item, back, sessionName, from } = props;
  const { picture } = from.items;
  const within = withinOf(item);
  const organization = within?.organization ?? "";
  const read = useCallback((src: string) => picture(organization, src), [picture, organization]);
  const body = bodyOf(item, from, sessionName);
  if (!body) return null;
  const said = "mention" in item ? saidIn(item.mention) : undefined;
  return (
    <ReadPicture value={read}>
      <WrittenOn on={within && { list: within }} back={back && !(said && linksTo(said, back)) ? back : null}>
        <aside
          className="kd-needs-about"
          aria-label="What it is about"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls by the keys only while it has the focus.
          tabIndex={0}
        >
          {body}
        </aside>
      </WrittenOn>
    </ReadPicture>
  );
}
