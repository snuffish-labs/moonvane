// Home (NS1, board "New session"): the sky an empty session shows, before there is a session. Its message box also
// holds the folder, the mode and the model, and the session starts when the first message is sent.

import {
  capabilitiesFor,
  type ImageInput,
  type PermissionMode,
  PROVIDER_IDS,
  type ProviderId,
  type RecentFolder,
  type SlashCommandInfo,
} from "@moonvane/core/protocol";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CloudRepository, CloudStart } from "../../main/cloud/cloud-start.js";
import type { OpenPlan } from "../../main/plans/plans.js";
import type { ServerState } from "../../main/server/server-sessions.js";
import type { FolderFiles } from "../../main/sessions/folder-files.js";
import type { CoordinatorHere, SessionFolder } from "../../main/sessions/session-folder.js";
import { cloudHost } from "../../shared/cloud-host.js";
import type { ShortcutId } from "../../shared/default-keys.js";
import type { EarlyAsk } from "../../shared/early-start.js";
import type { WorktreeBase } from "../../shared/ipc.js";
import type { ScheduleAsk, TrustAsk, When } from "../../shared/schedule.js";
import { Spark } from "../../ui/components/Spark.js";
import { isAside } from "../../ui/sheet-open.js";
import { isKey } from "../bound-keys.js";
import { bridge } from "../bridge.js";
import { Composer } from "../chat/Composer.js";
import { EmptyMore, EmptySky, FolderErrors, Ground, useSessionFolder } from "../chat/EmptySession.js";
import { insideOpenFence } from "../chat/fences.js";
import { withFiles } from "../chat/files.js";
import { useAttachments } from "../chat/images.js";
import { answerOf } from "../chat/use-file-names.js";
import { useFiles } from "../chat/use-files.js";
import type { ItemDraft } from "../devops/start/item-draft.js";
import { messageWith } from "../devops/start/message.js";
import { errorText } from "../error-text.js";
import { lazyView } from "../lazy-view.js";
import { type ProviderModelChoice, providerName } from "../parts/provider-badge.js";
import type { PickedTemplate } from "../parts/use-template.js";
import { saysWhen } from "../schedule/words.js";
import { bashCommand } from "../session/session-client.js";
import { folderName } from "../window/sessions.js";
import { ANTIGRAVITY_MODELS, MODELS, MODES } from "./choices.js";
import { EarlyLine, type EarlyStarter, useEarlyStart } from "./early-start.js";
import { FolderMenu, type Others } from "./FolderMenu.js";
import { type ModelGroup, ModelMenu, PickMenu } from "./PickMenu.js";
import { type ServerStart, serverStartOf } from "./server-start.js";
import { type StartTemplates, useStartTemplate } from "./start-template.js";
import { type Place, type Where, WhereMenu } from "./WhereMenu.js";
import type { Busy } from "./WorktreeNote.js";

/** What a session starts with. */
export type FirstMessage = { text: string; images: ImageInput[] };
export type StartIn = {
  cwd: string;
  /** The folders it works in too; none for a coordinator. */
  folders: string[];
  mode: PermissionMode | null;
  model: string | null;
  /** Which provider runs the session; absent for the default Claude backend. */
  provider?: ProviderId;
};

// Only a session from a work item needs it.
const ItemContext = lazyView(async () => (await import("../devops/start/ItemContext.js")).ItemContext);
// Only a message for claude.ai needs it.
const CloudNote = lazyView(async () => (await import("./CloudNote.js")).CloudNote);
// Only a message for your own server needs it.
const ServerNote = lazyView(async () => (await import("./CloudNote.js")).ServerNote);
// Only a folder in git needs it, and the window opens on home.
const WorktreeNote = lazyView(async () => (await import("./WorktreeNote.js")).WorktreeNote);
// Only a message for a coordinator that is there needs it.
const CoordinatorNote = lazyView(async () => (await import("./CoordinatorNote.js")).CoordinatorNote);
// The window opens on home. The clock comes right after its first paint, alone at its end of the row, so nothing moves.
const WhenMenu = lazyView(async () => (await import("../schedule/WhenMenu.js")).WhenMenu);
// Only a schedule in a folder with settings of its own needs it.
const TrustFirst = lazyView(async () => (await import("../schedule/TrustFirst.js")).TrustFirst);

const NO_COMMANDS: SlashCommandInfo[] = [];

const pathOnDisk = (file: File) => bridge().filePath(file);

/** What is written and picked on home, kept by the window so it is still there after a look at another session. */
export function useHomeDraft() {
  const [folder, setFolder] = useState<string | null>(null);
  /** The folders ticked beside the one it starts in. That one may be among them, and then goes unsaid. */
  const [ticked, setTicked] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  /** Undefined until one is picked: a coordinator that is there then keeps its own. */
  const [mode, setMode] = useState<PermissionMode | null>();
  const [model, setModel] = useState<string | null>();
  /** Undefined until a non-default provider is picked in the grouped Model menu. */
  const [provider, setProvider] = useState<ProviderId | undefined>();
  /** Where its message goes, once picked: until then the folder says, by its project's setting. */
  const [where, setWhere] = useState<Place | null>(null);
  /** Where a new worktree branches from: the folder's HEAD or the repository's default branch. */
  const [worktreeBase, setWorktreeBase] = useState<WorktreeBase>("head");
  /** When it starts, for one that starts on a schedule; null for now. */
  const [when, setWhen] = useState<When | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  /** The work item or failed build the session is for, with what Claude gets to read of it (plan DO10). */
  const [from, setFrom] = useState<ItemDraft | null>(null);
  /** The template its surface starts from (plan LB6), shown as a chip on the message box. */
  const [template, setTemplate] = useState<PickedTemplate | null>(null);
  const images = useAttachments(setError);
  const files = useFiles({ draft: message, setDraft: setMessage }, pathOnDisk);
  const [focusSignal, setFocusSignal] = useState(0);
  const focus = useCallback(() => setFocusSignal((n) => n + 1), []);
  const { restore } = images;
  const { take: takeFiles } = files;
  /** Once a session has started from it: the next one starts blank, in the folder shown last. */
  const clear = useCallback(() => {
    setFolder(null);
    setTicked([]);
    setMessage("");
    setMode(undefined);
    setModel(undefined);
    setProvider(undefined);
    setWhere(null);
    setWorktreeBase("head");
    setWhen(null);
    setFrom(null);
    setTemplate(null);
    restore([]);
    takeFiles();
  }, [restore, takeFiles]);
  /** Nothing the user wrote is in it: what a work item filled in is no loss. */
  const blank =
    images.attachments.length === 0 && files.files.length === 0 && ["", from?.words].includes(message.trim());
  /** Forgets a folder picked for a message that was never written, and a work item with it. */
  const forget = () => {
    if (!blank) return;
    setFolder(null);
    setTicked([]);
    setWhen(null);
    setMessage("");
    setFrom(null);
    setTemplate(null);
  };
  /** Fills it in for a work item, over what the user had written. */
  const startFrom = (next: ItemDraft) => {
    // An item picked before this one goes, with the words it filled in.
    const own = (from && message.startsWith(from.words) ? message.slice(from.words.length) : message).trim();
    setMessage(own ? `${next.words}\n\n${own}` : next.words);
    setFolder(next.folder);
    // They were ticked for other work, and Claude may change files there.
    setTicked([]);
    setWhen(null);
    setFrom(next);
    setError(null);
  };
  /** Puts a template from the Library on it. One with nothing written starts in the template's project. */
  const startWith = (next: PickedTemplate) => {
    // A draft under way keeps its folder: the folders ticked beside it were ticked for that work.
    if (blank && next.shelf === "project") setFolder(next.folder);
    setTemplate(next);
    setError(null);
  };
  return {
    ...{
      folder,
      setFolder,
      ticked,
      setTicked,
      message,
      setMessage,
      mode,
      setMode,
      model,
      setModel,
      provider,
      setProvider,
      error,
      setError,
    },
    ...{ where, setWhere, worktreeBase, setWorktreeBase, when, setWhen },
    ...{
      starting,
      setStarting,
      images,
      files,
      focusSignal,
      focus,
      clear,
      from,
      status: from && `from ${from.name}`,
      setFrom,
      template,
      setTemplate,
      forget,
      startFrom,
      startWith,
    },
  };
}

export type HomeProps = {
  /** ⌘ on a Mac, Ctrl elsewhere, for the key chips. */
  mac: boolean;
  draft: ReturnType<typeof useHomeDraft>;
  /** The folder of the session shown last, which home starts in until another is picked. */
  lastFolder: string | null;
  /** Folders Claude Code worked in, newest first (`moonvane.recentFolders()`). */
  recent: RecentFolder[];
  /** The model a session starts on without a pick, in words (`moonvane.claudeDefaultModel()`); null while unknown. */
  defaultModel: string | null;
  /** The user's default provider from Settings; defaults to Claude. */
  defaultProvider?: ProviderId | undefined;
  /** Optional per-provider model lists from `providers.status()`. */
  providerModels?: Partial<Record<ProviderId, readonly ProviderModelChoice[]>> | undefined;
  /** A sheet is open over home, so its keys are the sheet's. */
  covered: boolean;
  /** The system's folder picker; null when the user cancels. */
  pickFolder: () => Promise<string | null>;
  /** What the sky shows of a folder (`moonvane.folderAt()`). */
  readFolder: (cwd: string) => Promise<SessionFolder>;
  /** The files `@` finds in a folder (`moonvane.filesAt()`). */
  readFiles: (cwd: string) => Promise<FolderFiles[]>;
  /**
   * Starts a session with its first message, from the draft's work item if it has one; a rejection is shown over the
   * box, which keeps the message. With `coordinate` the message goes to the folder's coordinator, the one its repository
   * has or a new one, in place of a session of its own (decision 0071); with `worktree` its session gets a new one.
   */
  onStart: (at: StartIn, first: FirstMessage, where: Where, worktreeBase?: WorktreeBase) => Promise<void>;
  /** The templates a session can start from (`moonvane.templates`); without it the draft's template isn't used. */
  templates?: StartTemplates | undefined;
  /**
   * False while Settings › Surfaces has New session offer no templates under the message box, in the starters' place.
   * One that is on the draft, as from the Library, is used all the same.
   */
  templateTiles?: boolean;
  /** Shows the Library, from the templates under the message box. */
  onLibrary: () => void;
  /** Starts Claude Code before you send (`moonvane.earlyStart`). */
  earlyStart: EarlyStarter;
  /** Has the session start on a schedule (`moonvane.schedules.add()`), or resolves with what to ask first; a rejection is shown as `onStart`'s is. */
  onSchedule: (ask: ScheduleAsk) => Promise<TrustAsk | null>;
  /** The sessions in a turn or waiting for the user, which a new one could get in the way of. */
  busy: readonly Busy[];
  /**
   * Run as phases (plan M4, HO2b): a session on the first phase not done of the plan `file`, or of one the user picks
   * when it is null, with the message, if any, after the one naming the phase.
   */
  onRunPlan: (at: StartIn, first: FirstMessage, file: string | null) => Promise<void>;
  /** New plan: the sheet to make one in for this folder, from `goal`, the message; `first` goes with its phase 1. */
  onNewPlan: (at: StartIn, first: FirstMessage, goal: string, worktree?: boolean) => void;
  /**
   * Run in cloud (decision 1546): opens claude.ai with `task` and the repository of `cwd` filled in
   * (`moonvane.openCloud()`); a rejection is shown over the box, which keeps the message.
   */
  onOpenCloud: (cwd: string, task: string) => Promise<void>;
  /**
   * Your own server (`moonvane.settings.ownServer`, plan SV6), left out while you have none. `onStart` starts a session
   * there on `task`; a rejection is shown as the other `onStart`'s is.
   */
  server?: { state: ServerState; onStart: (at: StartIn, task: string) => Promise<void> } | undefined;
  /** The folder's plans with a phase left to do (`moonvane.plan.open()`). */
  openPlans: (cwd: string) => Promise<OpenPlan[]>;
  /** Review on the uncommitted files: a session of its own, opened on its Review tab. */
  onReview: (at: StartIn) => Promise<void>;
  /** Continue on the folder's last session. */
  onContinue: (sessionId: string) => Promise<void>;
  /** "Resume a CLI session" (⇧⌘O): History, where every Claude Code session can be reopened. */
  onResume: () => void;
};

type Picked = Pick<StartIn, "mode" | "model">;

/** The mode and model a session starts with: the ones picked, else those `its` coordinator starts its sessions with. */
const picksOf = ({ mode, model }: HomeProps["draft"], its: Picked | undefined): Picked => ({
  mode: mode === undefined ? (its?.mode ?? null) : mode,
  model: model === undefined ? (its?.model ?? null) : model,
});

/** Whether a word starts with `/` where the box lists commands: not in a shell line or an open code block. */
const namesCommand = (message: string): boolean =>
  bashCommand(message) === null &&
  [...message.matchAll(/(?<!\S)\//g)].some(({ index }) => !insideOpenFence(message.slice(0, index)));

/**
 * The session that Claude Code starts early for, without the servers you turned off for a work item; null while none can
 * start before you send. Until the folder is read its project can still ask for a new worktree, which is no folder yet.
 * One for a new worktree or a set time can't use what starts here, so that only starts for a `/`, to list its commands.
 */
function earlyAskOf(
  draft: HomeProps["draft"],
  cwd: string | null,
  folder: SessionFolder | null,
  { where }: ReturnType<typeof placeIn>,
  when: When | null,
  picks: Picked,
  provider: ProviderId,
): EarlyAsk | null {
  if (provider !== "claude") return null;
  if (cwd === null || folder === null || where === "coordinate" || isAway(draft.where)) return null;
  if (!startsHere(where, when) && !namesCommand(draft.message)) return null;
  return { cwd, ...picks, blockedServers: (draft.from?.blockAdoTools && draft.from.adoTools) || [] };
}

/** Whether the session starts in the folder itself once you send, so on what started there early. */
const startsHere = (where: Where, when: When | null) => where === "folder" && when === null;

/** What home shows of the early start: its line, where the session goes on in it, and the commands for `/`. */
function shownOf(
  { now, offered }: Pick<ReturnType<typeof useEarlyStart>, "now" | "offered">,
  folder: string | null,
  draft: HomeProps["draft"],
  { where }: ReturnType<typeof placeIn>,
  when: When | null,
) {
  // What claude.ai or a server offers isn't known here, and a coordinator is no session of the folder.
  const lists = offered?.cwd === folder && where !== "coordinate" && !isAway(draft.where);
  return { line: startsHere(where, when) ? now : null, commands: lists && offered ? offered.commands : NO_COMMANDS };
}

/** Home's rows for the mode: the user's own first, then Claude Code's. */
const MODE_ROWS = [
  { value: null, label: "Default mode", note: "from your Claude Code settings" },
  ...MODES.map(({ value, label, says, note }) => ({ value, label, note: says, title: note })),
];

/** The provider sections shown in New session's grouped Model menu, default provider first. */
function modelGroupsOf(
  defaultProvider: ProviderId,
  defaultModel: string | null,
  providerModels: HomeProps["providerModels"],
  serverOnly: boolean,
): ModelGroup[] {
  const order: ProviderId[] = serverOnly
    ? ["claude"]
    : [defaultProvider, ...PROVIDER_IDS.filter((p) => p !== defaultProvider)];
  return order.map((provider) => {
    const fallback =
      provider === "claude"
        ? MODELS.map((m) => (m.value === null ? { ...m, label: defaultModel ?? m.label } : m))
        : ANTIGRAVITY_MODELS;
    const choices = providerModels?.[provider] ?? fallback;
    const upper = providerName(provider).toUpperCase();
    const heading = provider === defaultProvider ? `${upper} · DEFAULT` : upper;
    return { provider, heading, choices };
  });
}

/** The mode and the grouped provider/model picker. */
function Picks(
  props: Pick<HomeProps, "draft" | "defaultModel" | "providerModels"> & {
    picks: Picked;
    provider: ProviderId;
    defaultProvider: ProviderId;
    serverOnly: boolean;
  },
) {
  const { draft, picks, defaultModel, providerModels, provider, defaultProvider, serverOnly } = props;
  const groups = modelGroupsOf(defaultProvider, defaultModel, providerModels, serverOnly);
  return (
    <>
      <PickMenu
        name="Mode"
        choices={MODE_ROWS}
        picked={picks.mode}
        onPick={(to) => {
          draft.setMode(to);
          draft.focus();
        }}
      />
      <ModelMenu
        groups={groups}
        provider={serverOnly ? "claude" : provider}
        defaultProvider={defaultProvider}
        picked={picks.model}
        onPick={(toProvider, toModel) => {
          draft.setProvider(toProvider === defaultProvider ? undefined : toProvider);
          draft.setModel(toModel);
          draft.focus();
        }}
      />
    </>
  );
}

/** Where a cloud session runs, in place of the folder's path. */
const cloudPlace = ({ repository, from }: CloudRepository) =>
  `${cloudHost(repository) === "GitHub" ? "github.com/" : ""}${repository}${from ? ` at ${from.branch}` : ""} · runs on claude.ai`;

/** The folder as a place a cloud session can start from; null while it is read and where claude.ai can't clone it. */
const cloudOf = (start: CloudStart | undefined) => (start && !("refused" in start) ? start : null);

/** What a session away from this computer is called, in what home says it can't have. */
const nameAway = ({ shown, on }: Away) => (shown === "cloud" ? "A cloud session" : `A session on ${on}`);

/** Why what is written can't go to `what`, a session elsewhere, as it is; null when it can. */
const awayRefusal = (what: string, command: string | null, images: number, files: number) =>
  command !== null
    ? `${what} takes a task, not a command. Pick This folder to run this here.`
    : // The link to claude.ai carries text alone, and so does the word that starts a session on a server.
      images > 0 || files > 0
      ? `${what} starts from text alone. Remove the ${
          images > 0 && files > 0 ? "images and files" : images > 0 ? "images" : "attached files"
        }, or pick This folder.`
      : null;

/** Why what is written can't wait for its time as it is; null when it can. */
const waitRefusal = (command: string | null, images: number) =>
  command !== null
    ? "A schedule takes a message for Claude, not a command. Pick Now in the clock's menu to run this."
    : images > 0
      ? "A schedule keeps text and files, not images. Remove the images, or pick Now in the clock's menu."
      : null;

/** Why the session on home can only start now; undefined when it can wait for its time. `read`: its folder was. */
function onlyNow(draft: HomeProps["draft"], { where, away }: ReturnType<typeof placeIn>, read: boolean) {
  if (where === "coordinate") return "A coordinator gets its message now. Pick This folder to start at a set time.";
  if (away?.shown === "server") return `${nameAway(away)} starts now. Pick This folder to start at a set time.`;
  if (away || (draft.where === "cloud" && !read))
    return "A cloud session starts on claude.ai. Pick This folder to start at a set time.";
  return draft.from ? `A session for ${draft.from.name} can only start now.` : undefined;
}

/** When the session starts, if that isn't now, and what home says of it: under its question, and on Send. */
function waitOf(draft: HomeProps["draft"], place: ReturnType<typeof placeIn>, read: boolean) {
  const cant = onlyNow(draft, place, read);
  const when = cant === undefined ? draft.when : null;
  if (when) return { cant, when, says: saysWhen(when, Date.now()), send: "Schedule" };
  return { cant, when, send: place.away?.send };
}

/** What home shows in place of the folder's own while the message goes to claude.ai or your server, `on` which it runs. */
type Away = {
  shown: "cloud" | "server";
  on: string;
  runs: string;
  send?: string;
  /** Why your server can't have it now. It then goes nowhere: here it would run where you didn't pick. */
  refused?: string;
};

const isAway = (where: Place | null) => where === "cloud" || where === "server";

/** Where a session away from this computer runs; null where none is picked, or claude.ai can't clone the folder. */
function awayOf(picked: Place | null, folder: SessionFolder | null, there: ServerStart | undefined): Away | null {
  const start = picked === "cloud" ? cloudOf(folder?.cloud) : null;
  if (start) return { shown: "cloud", on: "claude.ai", runs: cloudPlace(start), send: "Open on claude.ai" };
  if (picked !== "server") return null;
  if (!there)
    return {
      ...{ shown: "server", on: "your server", runs: "runs on your server" },
      refused: "MoonVane has no server of yours now. Connect one in Settings, or pick where this runs again.",
    };
  if ("refused" in there)
    return { shown: "server", on: there.name, runs: `runs on ${there.name}`, refused: there.refused };
  const what = there.repository === null ? "" : `${there.repository} · `;
  return { shown: "server", on: there.name, runs: `${what}runs on ${there.name}` };
}

/**
 * Where the message goes: what is `picked`, else what the folder's project says, in a folder that can have it. `away`
 * is there while your server is picked, or Run in cloud for a folder that can go there.
 */
function placeIn(
  picked: Place | null,
  folder: SessionFolder | null,
  server: ServerState | undefined,
  cloudSupported = true,
) {
  const effective = !cloudSupported && picked === "cloud" ? null : picked;
  const offer = folder?.worktree;
  const noWorktree = offer && "cant" in offer ? offer.cant : undefined;
  // A folder that can't go to the cloud starts as one where nothing was picked.
  const here = effective === "cloud" || effective === "server" ? null : effective;
  const wanted = here === "worktree" || (here === null && offer?.always === true);
  const where: Where = wanted ? (noWorktree === undefined ? "worktree" : "folder") : (here ?? "folder");
  const there = serverStartOf(server, folder?.repository);
  return { where, wanted, noWorktree, there, away: awayOf(effective, folder, there) };
}

/** What home says under its buttons of where the session goes: of what is picked elsewhere, else of a worktree. */
function Said(props: {
  picked: Place | null;
  folder: string;
  state: SessionFolder | null;
  place: ReturnType<typeof placeIn>;
  worktreeBase: WorktreeBase;
  /** The coordinator the message goes to, when it is there already. */
  its: CoordinatorHere | undefined;
  picks: Picked;
  defaultModel: string | null;
  busy: readonly Busy[];
  mac: boolean;
  onWorktree: () => void;
}) {
  const { state, place, its, picks, defaultModel } = props;
  return (
    // There before its words are, so a screen reader hears them when they come.
    <div className="kd-home-said" role="status">
      {props.picked === "cloud" ? (
        <Suspense fallback={null}>
          <CloudNote start={state?.cloud} uncommitted={state?.uncommitted ?? 0} />
        </Suspense>
      ) : props.picked === "server" && place.there ? (
        <Suspense fallback={null}>
          <ServerNote there={place.there} start={state?.cloud} uncommitted={state?.uncommitted ?? 0} />
        </Suspense>
      ) : its ? (
        <Suspense fallback={null}>
          <CoordinatorNote {...{ its, picks, defaultModel }} />
        </Suspense>
      ) : (
        state?.worktree && (
          <Suspense fallback={null}>
            <WorktreeNote
              folder={props.folder}
              offer={state.worktree}
              where={place.where}
              wanted={place.wanted}
              worktreeBase={props.worktreeBase}
              changes={state}
              busy={props.busy}
              mac={props.mac}
              onPick={props.onWorktree}
            />
          </Suspense>
        )
      )}
    </div>
  );
}

/** Reads what `@` finds in the folders. A coordinator may run in another of its own, so it gets whole paths. */
function useListFiles(
  folder: string | null,
  others: readonly string[],
  where: Where,
  readFiles: HomeProps["readFiles"],
) {
  const from = where === "coordinate" ? null : folder;
  return useMemo(() => {
    if (folder === null) return undefined;
    // One that can't be read leaves the others theirs.
    const read = (one: string) =>
      readFiles(one).catch((err: unknown) => [{ folder: one, paths: [], problem: errorText(err) }]);
    return async () => answerOf((await Promise.all([folder, ...others].map(read))).flat(), from);
  }, [folder, others, from, readFiles]);
}

/** The folders the session works in beside `folder`, and how the folder menu changes them. */
function useOthers(
  { ticked, setTicked }: HomeProps["draft"],
  folder: string | null,
  { where, away }: ReturnType<typeof placeIn>,
  extraFolders: boolean,
): Others & { choose: (path: string) => void } {
  // Those picked in the system's picker stay in the menu, where starting in another folder leaves them to tick.
  const [chosen, setChosen] = useState<string[]>([]);
  const can = extraFolders && where !== "coordinate" && !away;
  return {
    can,
    others: useMemo(() => (can ? ticked.filter((path) => path !== folder) : []), [can, ticked, folder]),
    more: [...chosen, ...ticked],
    tick: (path) => setTicked((was) => (was.includes(path) ? was.filter((one) => one !== path) : [...was, path])),
    choose: (path) => setChosen((was) => [...was, path]),
  };
}

/** What Schedule asked of a folder's settings, until you answer it or pick another folder or Now. */
function useTrustFirst(
  folder: string | null,
  when: When | null,
  mac: boolean,
  schedule: (when: When, trusted: string | false) => void,
  onCancel: () => void,
) {
  const [asked, setAsked] = useState<{ folder: string; asks: TrustAsk; nth: number } | null>(null);
  const ask = (what: { folder: string; asks: TrustAsk } | null) =>
    setAsked((was) => what && { ...what, nth: (was?.nth ?? 0) + 1 });
  if (!asked || !when || asked.folder !== folder) return { ask, question: null };
  const over = (then: () => void) => {
    setAsked(null);
    then();
  };
  const question = (
    <Suspense fallback={null}>
      <TrustFirst
        // Asked again, it takes the focus again: the message box had it, and was off meanwhile.
        key={asked.nth}
        folder={folderName(folder)}
        asks={asked.asks}
        mac={mac}
        onAnswer={(trusted) => over(() => schedule(when, trusted))}
        onCancel={() => over(onCancel)}
      />
      <Ground />
    </Suspense>
  );
  return { ask, question };
}

/** The folder it starts in. A work item's project says where its code is, so an unknown one asks instead of guessing. */
const folderOf = ({ draft, lastFolder, recent }: HomeProps): string | null =>
  draft.folder ?? (draft.from ? null : (lastFolder ?? recent[0]?.path ?? null));

/** Effective provider and StartIn patch for New session. */
function homeProviderOf(draftProvider: ProviderId | undefined, defaultProvider: ProviderId | undefined) {
  const fallback = defaultProvider ?? "claude";
  const active: ProviderId = draftProvider ?? fallback;
  const start = draftProvider !== undefined || fallback !== "claude" ? { provider: active } : {};
  return {
    defaultProvider: fallback,
    activeProvider: active,
    cloudSupported: active === "claude",
    providerStart: start,
  };
}

function composerPlaceholder(folder: string | null, provider: ProviderId, canOpenEmpty: boolean): string | undefined {
  if (folder === null) return "Describe a task";
  const base = `Message ${providerName(provider)}`;
  if (canOpenEmpty) return `${base}, or press ↵ to open a session`;
  return provider === "antigravity" ? base : undefined;
}

const hasFirstMessage = (sent: FirstMessage) => sent.text.trim() !== "" || sent.images.length > 0;

function emptyOpenOf(
  folder: string | null,
  state: SessionFolder | null,
  draft: Pick<HomeProps["draft"], "where" | "from">,
  place: ReturnType<typeof placeIn>,
  when: When | null,
  cloudSupported: boolean,
): "Open" | undefined {
  if (folder === null || when !== null || place.away !== null || draft.from !== null) return undefined;
  const awayPending = state === null && (draft.where === "server" || (draft.where === "cloud" && cloudSupported));
  return awayPending ? undefined : "Open";
}

/** The one screen that starts a session. The window shows it whenever no session is, and on ⌘N. */
export function Home(props: HomeProps) {
  const { mac, draft, recent, covered, readFolder, readFiles } = props;
  const { images, files, setError, setStarting } = draft;
  const { defaultProvider, activeProvider, cloudSupported, providerStart } = homeProviderOf(
    draft.provider,
    props.defaultProvider,
  );
  const folder = folderOf(props);
  const server = props.server?.state;
  const reading = useRef<{ folder: string; read: Promise<SessionFolder> } | null>(null);
  const read = useCallback(() => {
    if (folder === null) return Promise.reject(new Error("No folder is picked"));
    const mine = { folder, read: readFolder(folder) };
    const over = () => {
      if (reading.current === mine) reading.current = null;
    };
    reading.current = mine;
    mine.read.then(over, over);
    return mine.read;
  }, [folder, readFolder]);
  /** What the read under way finds, for a message sent before it was in. */
  const readNow = () => (reading.current?.folder === folder ? reading.current.read : read());
  const { state, error } = useSessionFolder(read, folder !== null, true);
  const folderButton = useRef<HTMLButtonElement>(null);
  const place = placeIn(draft.where, state, server, cloudSupported);
  const works = useOthers(draft, folder, place, capabilitiesFor(activeProvider).extraFolders);
  const listFiles = useListFiles(folder, works.others, place.where, readFiles);
  const its = place.where === "coordinate" ? state?.coordinator : undefined;
  const wait = waitOf(draft, place, state !== null);
  const picks = picksOf(draft, its);
  const early = useEarlyStart(
    props.earlyStart,
    earlyAskOf(draft, folder, state, place, wait.when, picks, activeProvider),
    draft.message.trim() !== "",
    !startsHere(place.where, wait.when),
  );
  const { line, commands } = shownOf(early, folder, draft, place, wait.when);
  const pickWhere = (to: Place) => {
    draft.setWhere(to);
    setError(null);
    draft.focus();
  };

  const pick = (path: string) => {
    draft.setFolder(path);
    setError(null);
    draft.focus();
  };
  const browse = () =>
    void props.pickFolder().then(
      (picked) => {
        if (!picked) return;
        works.choose(picked);
        pick(picked);
      },
      (err: unknown) => setError(errorText(err)),
    );
  const start = useStartTemplate(props.templates, draft, folder, {
    ...{ onLibrary: props.onLibrary, mac },
    tiles: props.templateTiles ?? true,
  });
  // A `!` with no command after it runs nothing, as in a session; with an image, file or template it is a message.
  const command =
    images.attachments.length === 0 && files.files.length === 0 && !start.template ? bashCommand(draft.message) : null;
  const nothing = command === "";
  const run = async (how: (at: StartIn) => Promise<void>) => {
    if (folder === null || draft.starting) return;
    setStarting(true);
    setError(null);
    try {
      await early.sent(() =>
        how({ cwd: folder, folders: [...works.others], ...picksOf(draft, undefined), ...providerStart }),
      );
    } catch (err) {
      setError(errorText(err));
      draft.focus();
    } finally {
      setStarting(false);
    }
  };
  const { parts, host } = draft.from ?? { parts: [], host: "Azure DevOps" as const };
  const pictures = () => images.attachments.map(({ mimeType, data }) => ({ mimeType, data }));
  const filePaths = () => files.files.map((f) => f.path);
  const first = (wrote = draft.message.trim()): FirstMessage => ({
    // A `!` line runs in the user's shell, so what others wrote never goes with one.
    text: withFiles(messageWith(wrote, command === null ? parts : [], host), filePaths()),
    images: pictures(),
  });
  /** Keeps it for its time, in place of starting it. True when the folder's settings were asked about first. */
  const schedule = async (when: When, { cwd, ...at }: StartIn, trusted?: string | false) => {
    const refusal = waitRefusal(command, images.attachments.length);
    if (refusal) throw new Error(refusal);
    // Sent before the folder was read: its project may always start in a new worktree.
    const { where } = state ? place : placeIn(draft.where, await readNow(), server, cloudSupported);
    const worktree = where === "worktree";
    const { text } = await start.first({ cwd, where: worktree ? "worktree" : "folder" }, first);
    const ask = { ...at, folder: cwd, message: text, worktree, when };
    const asks = await props.onSchedule({ ...ask, ...(trusted !== undefined && { trusted }) });
    trust.ask(asks && { folder: cwd, asks });
    // The window has emptied the form by now, its folder too, and the next one would land in the folder shown last.
    if (!asks) draft.setFolder(cwd);
    if (!asks) await start.used();
    return asks !== null;
  };
  const [pending, setPending] = useState<FirstMessage | null>(null);
  /** Starts the session, from the picked template if there is one, which then counts as used. */
  const startAt = async (at: StartIn, where: Where) => {
    // Only a template is read first: without one the session starts at once, before Send can be pressed again.
    const sent = start.template ? await start.first({ cwd: at.cwd, where }, first) : first();
    if (hasFirstMessage(sent)) setPending(sent);
    try {
      if (where === "worktree" && draft.worktreeBase === "default")
        await props.onStart(at, sent, where, draft.worktreeBase);
      else await props.onStart(at, sent, where);
      await start.used();
    } finally {
      setPending(null);
    }
  };
  /** Opens claude.ai with the task, or starts it on your server. A template stays on this computer. */
  const goAway = async (at: StartIn, away: Away) => {
    if (away.refused !== undefined) throw new Error(away.refused);
    const what = nameAway(away);
    const refusal = start.refusal(what) ?? awayRefusal(what, command, images.attachments.length, files.files.length);
    if (refusal) throw new Error(refusal);
    if (away.shown === "cloud") await props.onOpenCloud(at.cwd, first().text);
    else await props.server?.onStart(at, first().text);
  };
  const scheduleAt = (when: When, trusted?: string | false) => {
    let asks = false;
    void run(async (at) => {
      asks = await schedule(when, at, trusted);
      // Home stays, and the box was off meanwhile.
    }).then(() => asks || draft.focus());
  };
  const trust = useTrustFirst(folder, wait.when, mac, scheduleAt, draft.focus);
  const send = () => {
    if (wait.when) return scheduleAt(wait.when);
    // It may be in the middle of an answer, when the shell takes no line.
    if (place.where === "coordinate" && command !== null)
      return setError("A coordinator takes a message, not a command. Pick This folder to run this in a session.");
    void run(async (at) => {
      // Sent before the folder was read: its project may always start in a new worktree, and what goes elsewhere waits
      // to hear whether the folder can go there.
      const unread = !state && (draft.where === null || isAway(draft.where));
      const { where, away } = unread ? placeIn(draft.where, await readNow(), server, cloudSupported) : place;
      // Read first where it wasn't, or a mode nobody picked would take the place of its coordinator's own.
      if (where === "coordinate")
        return startAt({ ...at, ...picksOf(draft, (state ?? (await readNow())).coordinator) }, where);
      if (!away) return startAt(at, where);
      await goAway(at, away);
    });
  };
  /** Whether no time is picked, which a plan can't wait for; says so when one is. */
  const startsNow = () => {
    if (wait.when) setError("A plan starts now. Pick Now in the clock's menu to run it.");
    const refusal = start.refusal("A plan");
    if (!wait.when && refusal) setError(refusal);
    return !wait.when && !refusal;
  };
  const newPlan = (cwd: string) => {
    const at = { cwd, folders: [...works.others], ...picksOf(draft, undefined), ...providerStart };
    const extra = { text: withFiles(messageWith("", parts, host).trim(), filePaths()), images: pictures() };
    const goal = draft.message.trim();
    if (place.where === "worktree") props.onNewPlan(at, extra, goal, true);
    else props.onNewPlan(at, extra, goal);
  };

  const keys: readonly (readonly [ShortcutId, () => void])[] = [
    ["home.folder", () => (recent.length > 0 ? folderButton.current?.click() : browse())],
    ["home.resume", props.onResume],
    ["session.message", draft.focus],
    [
      "home.worktree",
      () => {
        if (draft.starting || folder === null) return;
        if (place.noWorktree === undefined) return pickWhere(place.where === "worktree" ? "folder" : "worktree");
        setError(`No new worktree here: ${place.noWorktree}`);
      },
    ],
  ];
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const act = keys.find(([id]) => isKey(e, id, mac))?.[1];
      const openLayer = [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]')].some(
        (el) => !isAside(el) && !el.hasAttribute("data-closed"),
      );
      if (covered || e.defaultPrevented || openLayer || !act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const boxProps = pending
    ? { value: "", attachments: [] as typeof images.attachments, from: undefined, note: undefined }
    : {
        value: draft.message,
        attachments: images.attachments,
        from: start.chip,
        note: folder !== null && (
          <>
            <Said
              picked={draft.where}
              folder={folder}
              state={state}
              place={place}
              worktreeBase={draft.worktreeBase}
              its={its}
              picks={picks}
              defaultModel={props.defaultModel}
              busy={props.busy}
              mac={mac}
              onWorktree={() => pickWhere("worktree")}
            />
            <EarlyLine now={line} />
          </>
        ),
      };

  const emptySend = emptyOpenOf(folder, state, draft, place, wait.when, cloudSupported);

  return (
    <section className="kd-home" aria-label="New session">
      {/* The chat's own column, so the sky and the message box look and move as they do in an empty session. */}
      <div className="kd-column" data-empty={pending ? undefined : ""} data-opened="">
        {pending ? (
          <StartingChat sent={pending} />
        ) : (
          <EmptySky
            cwd={folder}
            folder={state}
            draft={draft.message}
            loaded
            start={draft.from ? `${draft.from.verb} ${draft.from.name}` : undefined}
            inWorktree={place.where === "worktree"}
            place={place.away?.runs}
            starts={wait.says}
          />
        )}
        <Composer
          provider={activeProvider}
          oneLine={false}
          {...boxProps}
          onChange={(message) => {
            draft.setMessage(message);
            early.wrote();
          }}
          onSend={send}
          onEscape={() => false}
          // What is written while a session starts would go with the message it takes.
          disabled={draft.starting}
          placeholder={composerPlaceholder(folder, activeProvider, emptySend !== undefined)}
          held={folder === null || nothing}
          errors={[...(draft.error ? [draft.error] : []), ...files.problems]}
          queued={[]}
          onSendNow={() => undefined}
          onDelete={() => undefined}
          commands={commands}
          history={[]}
          onAttach={(picked) => !draft.starting && void images.attach(picked)}
          onRemoveAttachment={images.remove}
          onReplaceAttachment={(id, file) => void images.replace(id, file)}
          files={files}
          readFiles={listFiles}
          focusSignal={draft.focusSignal}
          mac={mac}
          send={wait.send}
          emptySend={emptySend}
          tools={
            <HomeTools
              {...{
                mac,
                folder,
                works,
                recent,
                folderButton,
                pick,
                browse,
                place,
                draft,
                picks,
                state,
                wait,
                first,
                run,
              }}
              provider={activeProvider}
              defaultProvider={defaultProvider}
              providerModels={props.providerModels}
              cloudSupported={cloudSupported}
              defaultModel={props.defaultModel}
              onResume={props.onResume}
              onWhere={pickWhere}
              openPlans={props.openPlans}
              onError={setError}
              onRunPlan={props.onRunPlan}
              onNewPlan={newPlan}
              startsNow={startsNow}
            />
          }
        />
        {!pending && (
          <HomeBelow
            trust={trust.question}
            draft={draft}
            folder={folder}
            state={state}
            error={error}
            tiles={start.tiles}
            onReview={() => void run(props.onReview)}
            onContinue={props.onContinue}
          />
        )}
      </div>
    </section>
  );
}

/** Picks whether a new worktree branches from the folder's current HEAD or the repository's default branch (plan WM3). */
function WorktreeBaseMenu(props: {
  branch: string | null;
  defaultBranch: string;
  picked: WorktreeBase;
  onPick: (base: WorktreeBase) => void;
}) {
  const { branch, defaultBranch, picked, onPick } = props;
  const distinct = branch !== null && branch !== defaultBranch;
  return (
    <PickMenu
      name="Branch base"
      picked={picked}
      choices={[
        { value: "head", label: distinct ? `from ${branch}` : "from HEAD", note: "Current folder commit" },
        {
          value: "default",
          label: distinct ? `from ${defaultBranch}` : `from latest ${defaultBranch}`,
          note: `Fetch and branch from ${defaultBranch}`,
        },
      ]}
      onPick={(value) => onPick(value ?? "head")}
    />
  );
}

/** The buttons along the bottom of New session's message box: folder, mode, model, where and when. */
function HomeTools(props: {
  mac: boolean;
  folder: string | null;
  works: Others;
  recent: RecentFolder[];
  folderButton: React.RefObject<HTMLButtonElement | null>;
  pick: (path: string) => void;
  browse: () => void;
  place: ReturnType<typeof placeIn>;
  draft: HomeProps["draft"];
  picks: Picked;
  state: SessionFolder | null;
  wait: ReturnType<typeof waitOf>;
  first: () => FirstMessage;
  run: (how: (at: StartIn) => Promise<void>) => Promise<void>;
  provider: ProviderId;
  defaultProvider: ProviderId;
  providerModels: HomeProps["providerModels"];
  cloudSupported: boolean;
  defaultModel: string | null;
  onResume: () => void;
  onWhere: (to: Place) => void;
  openPlans: HomeProps["openPlans"];
  onError: (err: string | null) => void;
  onRunPlan: HomeProps["onRunPlan"];
  onNewPlan: (cwd: string) => void;
  startsNow: () => boolean;
}) {
  const { mac, folder, works, recent, folderButton, pick, browse, place, draft, picks, state, wait, first, run } =
    props;
  const defaultBranch =
    place.where === "worktree" && !place.away && state?.worktree && !("cant" in state.worktree)
      ? state.worktree.defaultBranch
      : undefined;
  return (
    <div className="kd-home-tools">
      <FolderMenu
        mac={mac}
        folder={folder}
        works={works}
        recent={recent}
        button={folderButton}
        onPick={pick}
        onBrowse={browse}
        onResume={props.onResume}
      />
      {/* claude.ai has its own mode and model. */}
      {place.away?.shown !== "cloud" && (
        // What a server's own settings say isn't known here.
        <Picks
          draft={draft}
          picks={picks}
          provider={props.provider}
          defaultProvider={props.defaultProvider}
          providerModels={props.providerModels}
          serverOnly={place.away?.shown === "server"}
          defaultModel={place.away ? null : props.defaultModel}
        />
      )}
      <WhereMenu
        folder={folder}
        disabled={draft.starting}
        where={place.away?.shown ?? place.where}
        coordinator={state?.coordinator?.folder}
        noWorktree={place.noWorktree}
        start={state?.cloud}
        cloudSupported={props.cloudSupported}
        there={place.there}
        mac={mac}
        onWhere={props.onWhere}
        read={props.openPlans}
        onError={props.onError}
        onRun={(file) => props.startsNow() && void run((at) => props.onRunPlan(at, first(), file))}
        written={draft.message.trim() !== ""}
        onNew={() => folder !== null && props.startsNow() && props.onNewPlan(folder)}
      />
      {defaultBranch && (
        <WorktreeBaseMenu
          branch={state?.branch ?? null}
          defaultBranch={defaultBranch}
          picked={draft.worktreeBase}
          onPick={(base) => {
            draft.setWorktreeBase(base);
            draft.focus();
          }}
        />
      )}
      <Suspense fallback={null}>
        <WhenMenu
          when={wait.when}
          cant={wait.cant}
          disabled={draft.starting}
          now={Date.now()}
          onPick={(to) => {
            draft.setWhen(to);
            props.onError(null);
          }}
          onDone={draft.focus}
        />
      </Suspense>
    </div>
  );
}

/** What stands under New session's message box: a schedule's trust card, a work item's details, or the starter cards. */
function HomeBelow(props: {
  trust: ReturnType<typeof useTrustFirst>["question"];
  draft: HomeProps["draft"];
  folder: string | null;
  state: SessionFolder | null;
  error: string | null;
  tiles: ReturnType<typeof useStartTemplate>["tiles"];
  onReview: () => void;
  onContinue: HomeProps["onContinue"];
}) {
  const { trust, draft, folder, state, error, tiles, onReview, onContinue } = props;
  if (trust) return trust;
  if (draft.from) {
    return (
      <>
        <Suspense fallback={null}>
          <ItemContext
            draft={draft.from}
            asksFolder={folder === null}
            onChange={(next) => {
              draft.setFrom(next);
              draft.focus();
            }}
          >
            <FolderErrors folder={state} error={error} />
          </ItemContext>
        </Suspense>
        <Ground />
      </>
    );
  }
  return (
    <EmptyMore
      folder={state}
      error={error}
      onStarter={(text) => {
        if (draft.starting) return;
        draft.setMessage(text);
        draft.focus();
      }}
      inPlace={tiles}
      onReview={onReview}
      onContinue={onContinue}
    />
  );
}

/** Draws the first message at Enter while main starts the session, so the chat shows in one frame (plan IM1). */
function StartingChat({ sent }: { sent: FirstMessage }) {
  const text = sent.text.trim();
  return (
    <div className="kd-chat" tabIndex={-1} aria-live="polite">
      <div className="kd-turn">
        <div className="kd-turn-mine">
          <div className="kd-turn-stick">
            <div className="kd-msg kd-msg-user" data-command={text.startsWith("! ") || undefined}>
              {text && (
                <div className="kd-said-all">
                  <div className="kd-said">{text}</div>
                </div>
              )}
              {sent.images.length > 0 && (
                <div className="kd-thumbs">
                  {sent.images.map((img, i) => (
                    <img
                      key={`${img.mimeType}:${img.data}`}
                      className="kd-thumb"
                      src={`data:${img.mimeType};base64,${img.data}`}
                      alt={`Attachment ${i + 1}`}
                    />
                  ))}
                </div>
              )}
            </div>
            <div className="kd-turn-state">
              <Spark size={16} spinner="working" />
              <span className="kd-turn-state-text">
                <strong>Working</strong>
              </span>
            </div>
          </div>
        </div>
        <div className="kd-turn-claude">
          <h3 className="kd-sr-only">Claude</h3>
          <p className="kd-turn-now" role="status">
            Starting
          </p>
        </div>
      </div>
    </div>
  );
}
