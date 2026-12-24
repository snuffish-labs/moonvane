// Home (NS1, board "New session"): the sky an empty session shows, before there is a session. Its message box also
// holds the folder, the mode and the model, and the session starts when the first message is sent.

import type { ImageInput, PermissionMode, RecentFolder } from "@moonvane/core/protocol";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, lazy, type RefObject, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { OpenPlan } from "../../main/plans/plans.js";
import type { SessionFolder } from "../../main/sessions/session-folder.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Composer } from "../chat/Composer.js";
import { EmptyMore, EmptySky, FolderErrors, Ground, useSessionFolder } from "../chat/EmptySession.js";
import { useAttachments } from "../chat/images.js";
import type { ItemDraft } from "../devops/start/item-draft.js";
import { messageWith } from "../devops/start/message.js";
import { modKey } from "../keys.js";
import { bashCommand } from "../session/session-client.js";
import { errorText } from "../window/actions.js";
import { ageOf, folderName, shortPath } from "../window/sessions.js";
import { MODELS, MODES } from "./choices.js";
import { type Where, WhereMenu } from "./WhereMenu.js";
import type { Busy } from "./WorktreeNote.js";

/** Recent folders that get a number key (1–4) in the folder menu. */
const KEYED = 4;

/** What a session starts with. */
export type FirstMessage = { text: string; images: ImageInput[] };
export type StartIn = { cwd: string; mode: PermissionMode | null; model: string | null };

/** A key with ⌘ (Ctrl off a Mac) and ⇧ as the chips write them, in lower case; empty with ⌥. */
const pressed = (
  e: Pick<globalThis.KeyboardEvent, "altKey" | "shiftKey" | "metaKey" | "ctrlKey" | "key">,
  mac: boolean,
) => (e.altKey ? "" : `${e.shiftKey ? "⇧" : ""}${(mac ? e.metaKey : e.ctrlKey) ? "⌘" : ""}${e.key.toLowerCase()}`);

// Only a session from a work item needs it.
const ItemContext = lazy(async () => ({ default: (await import("../devops/start/ItemContext.js")).ItemContext }));
// Only a folder in git needs it, and the window opens on home.
const WorktreeNote = lazy(async () => ({ default: (await import("./WorktreeNote.js")).WorktreeNote }));

/** What is written and picked on home, kept by the window so it is still there after a look at another session. */
export function useHomeDraft() {
  const [folder, setFolder] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [mode, setMode] = useState<PermissionMode | null>(null);
  const [model, setModel] = useState<string | null>(null);
  /** Where its message goes, once picked: until then the folder says, by its project's setting. */
  const [where, setWhere] = useState<Where | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  /** The work item or failed build the session is for, with what Claude gets to read of it (plan DO10). */
  const [from, setFrom] = useState<ItemDraft | null>(null);
  const images = useAttachments(setError);
  const [focusSignal, setFocusSignal] = useState(0);
  const focus = useCallback(() => setFocusSignal((n) => n + 1), []);
  const { restore } = images;
  /** Once a session has started from it: the next one starts blank, in the folder shown last. */
  const clear = useCallback(() => {
    setFolder(null);
    setMessage("");
    setMode(null);
    setModel(null);
    setWhere(null);
    setFrom(null);
    restore([]);
  }, [restore]);
  /** Nothing the user wrote is in it: what a work item filled in is no loss. */
  const blank = images.attachments.length === 0 && ["", from?.words].includes(message.trim());
  /** Forgets a folder picked for a message that was never written, and a work item with it. */
  const forget = () => {
    if (!blank) return;
    setFolder(null);
    setMessage("");
    setFrom(null);
  };
  /** Fills it in for a work item, over what the user had written. */
  const startFrom = (next: ItemDraft) => {
    // An item picked before this one goes, with the words it filled in.
    const own = (from && message.startsWith(from.words) ? message.slice(from.words.length) : message).trim();
    setMessage(own ? `${next.words}\n\n${own}` : next.words);
    setFolder(next.folder);
    setFrom(next);
    setError(null);
  };
  return {
    ...{ folder, setFolder, message, setMessage, mode, setMode, model, setModel, error, setError },
    ...{ where, setWhere },
    ...{
      starting,
      setStarting,
      images,
      focusSignal,
      focus,
      clear,
      from,
      status: from && `from ${from.name}`,
      setFrom,
      forget,
      startFrom,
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
  now: number;
  /** The model a session starts on without a pick, in words (`moonvane.claudeDefaultModel()`); null while unknown. */
  defaultModel: string | null;
  /** A sheet is open over home, so its keys are the sheet's. */
  covered: boolean;
  /** The system's folder picker; null when the user cancels. */
  pickFolder: () => Promise<string | null>;
  /** What the sky shows of a folder (`moonvane.folderAt()`). */
  readFolder: (cwd: string) => Promise<SessionFolder>;
  /**
   * Starts a session with its first message, from the draft's work item if it has one; a rejection is shown over the
   * box, which keeps the message. With `coordinate` the message goes to the folder's coordinator, the one its repository
   * has or a new one, in place of a session of its own (decision 0071); with `worktree` its session gets a new one.
   */
  onStart: (at: StartIn, first: FirstMessage, where: Where) => Promise<void>;
  /** The sessions in a turn or waiting for the user, which a new one could get in the way of. */
  busy: readonly Busy[];
  /**
   * Run as phases (plan M4, HO2b): a session on the first phase not done of the plan `file`, or of one the user picks
   * when it is null, with the message, if any, after the one naming the phase.
   */
  onRunPlan: (at: StartIn, first: FirstMessage, file: string | null) => Promise<void>;
  /** New plan: the sheet to make one in for this folder, from `goal`, the message; `first` goes with its phase 1. */
  onNewPlan: (at: StartIn, first: FirstMessage, goal: string) => void;
  /** The folder's plans with a phase left to do (`moonvane.plan.open()`). */
  openPlans: (cwd: string) => Promise<OpenPlan[]>;
  /** Review on the uncommitted files: a session of its own, opened on its Review tab. */
  onReview: (at: StartIn) => Promise<void>;
  /** Continue on the folder's last session. */
  onContinue: (sessionId: string) => Promise<void>;
  /** "Resume a CLI session" (⇧⌘O): History, where every Claude Code session can be reopened. */
  onResume: () => void;
};

const FolderIcon = () => (
  <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-home-folder-icon">
    <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />
  </svg>
);

/** The folder in the message box, and its menu (⌘O): recent folders on 1–4, any other (⌘O again) and the CLI's. */
function FolderMenu(props: {
  mac: boolean;
  folder: string | null;
  recent: RecentFolder[];
  now: number;
  /** The button, which home's ⌘O presses. */
  button: RefObject<HTMLButtonElement | null>;
  onPick: (path: string) => void;
  onBrowse: () => void;
  onResume: () => void;
}) {
  const { mac, folder, recent, now, onBrowse, onResume } = props;
  // A pick goes on to the message, so the closing menu leaves the focus alone; Esc goes back to where it was.
  const [went, setWent] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) setWent(false);
  }, [open]);
  const onPick = (path: string) => {
    setWent(true);
    props.onPick(path);
  };
  // The menu is over the window, whose own keys these would be too.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    const at = recent.slice(0, KEYED)[Number(pressed(e, mac)) - 1];
    const act = at ? () => onPick(at.path) : { "⌘o": onBrowse, "⇧⌘o": onResume }[pressed(e, mac)];
    if (!act) return;
    e.preventDefault();
    setOpen(false);
    act();
  };
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        ref={props.button}
        className="kd-button kd-home-folder"
        data-variant="secondary"
        title={folder ?? undefined}
      >
        <FolderIcon />
        <span>{folder ? folderName(folder) : "Choose folder…"}</span>
        <Kbd keys={modKey(mac, "O")} />
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-home-folders"
        aria-label="Folder"
        align="start"
        sideOffset={4}
        finalFocus={went ? "none" : "trigger"}
        onKeyDown={onKeyDown}
      >
        {recent.map((f, i) => (
          <MenuItem
            key={f.path}
            className="kd-ctx-item"
            value={f.path}
            label={f.name}
            title={f.path}
            aria-current={f.path === folder || undefined}
            onSelect={() => onPick(f.path)}
          >
            <FolderIcon />
            <span className="kd-home-folder-name">{f.name}</span>
            <span className="kd-home-folder-path">{shortPath(f.path)}</span>
            <span className="kd-home-folder-age">{ageOf(Math.max(0, now - f.lastUsed))}</span>
            {i < KEYED ? <Kbd keys={String(i + 1)} /> : <span className="kd-home-unkeyed" />}
          </MenuItem>
        ))}
        {recent.length > 0 && <MenuSeparator className="kd-ctx-rule" />}
        <MenuItem className="kd-ctx-item" value="browse" onSelect={onBrowse}>
          <span>Choose another folder…</span>
          <Kbd keys={modKey(mac, "O")} />
        </MenuItem>
        <MenuItem className="kd-ctx-item" value="resume" onSelect={onResume}>
          <span>Resume a CLI session…</span>
          <Kbd keys={modKey(mac, "O", true)} />
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** The mode and the model, which look like the buttons beside them. */
function Picks({ draft, defaultModel }: Pick<HomeProps, "draft" | "defaultModel">) {
  return (
    <>
      <span className="kd-select">
        <select
          className="kd-home-pick"
          aria-label="Mode"
          title="Default mode starts in your Claude Code settings' mode."
          value={draft.mode ?? ""}
          onChange={(e) => draft.setMode(MODES.find((m) => m.value === e.target.value)?.value ?? null)}
        >
          <option value="">Default mode</option>
          {MODES.map((m) => (
            <option key={m.value} value={m.value} title={m.note}>
              {m.label}
            </option>
          ))}
        </select>
      </span>
      <span className="kd-select">
        <select
          className="kd-home-pick"
          aria-label="Model"
          value={draft.model ?? ""}
          onChange={(e) => draft.setModel(MODELS.find((m) => (m.value ?? "") === e.target.value)?.value ?? null)}
        >
          {MODELS.map((m) => (
            <option key={m.label} value={m.value ?? ""}>
              {m.value === null ? (defaultModel ?? m.label) : m.label}
            </option>
          ))}
        </select>
      </span>
    </>
  );
}

/** Where the message goes: what is `picked`, else what the folder's project says, in a folder that can have it. */
function placeIn(picked: Where | null, folder: SessionFolder | null) {
  const offer = folder?.worktree;
  const noWorktree = offer && "cant" in offer ? offer.cant : undefined;
  const wanted = picked === "worktree" || (picked === null && offer?.always === true);
  const where: Where = wanted ? (noWorktree === undefined ? "worktree" : "folder") : (picked ?? "folder");
  return { where, wanted, noWorktree };
}

/** The one screen that starts a session. The window shows it whenever no session is, and on ⌘N. */
export function Home(props: HomeProps) {
  const { mac, draft, recent, covered, readFolder } = props;
  const { images, setError, setStarting } = draft;
  // A work item's project says where its code is, so an unknown one asks instead of guessing.
  const folder = draft.folder ?? (draft.from ? null : (props.lastFolder ?? recent[0]?.path ?? null));
  const read = useCallback(
    () => (folder === null ? Promise.reject(new Error("No folder is picked")) : readFolder(folder)),
    [folder, readFolder],
  );
  const { state, error } = useSessionFolder(read, folder !== null, true);
  const folderButton = useRef<HTMLButtonElement>(null);
  const place = placeIn(draft.where, state);
  const pickWhere = (to: Where) => {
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
      (picked) => picked && pick(picked),
      (err: unknown) => setError(errorText(err)),
    );
  // A `!` with no command after it runs nothing, as in a session; with an image it is a message.
  const command = images.attachments.length === 0 ? bashCommand(draft.message) : null;
  const nothing = command === "";
  const run = async (how: (at: StartIn) => Promise<void>) => {
    if (folder === null || draft.starting) return;
    setStarting(true);
    setError(null);
    try {
      await how({ cwd: folder, mode: draft.mode, model: draft.model });
    } catch (err) {
      setError(errorText(err));
      draft.focus();
    } finally {
      setStarting(false);
    }
  };
  const parts = draft.from?.parts ?? [];
  const pictures = () => images.attachments.map(({ mimeType, data }) => ({ mimeType, data }));
  const first = (): FirstMessage => ({
    // A `!` line runs in the user's shell, so what others wrote in Azure DevOps never goes with one.
    text: messageWith(draft.message.trim(), command === null ? parts : []),
    images: pictures(),
  });
  const send = () => {
    // It may be in the middle of an answer, when the shell takes no line.
    if (place.where === "coordinate" && command !== null)
      return setError("A coordinator takes a message, not a command. Pick This folder to run this in a session.");
    void run(async (at) => {
      // Sent before the folder was read: its project may always start in a new worktree.
      const { where } = state || draft.where !== null ? place : placeIn(null, await read());
      await props.onStart(at, first(), where);
    });
  };
  const newPlan = (cwd: string) =>
    props.onNewPlan(
      { cwd, mode: draft.mode, model: draft.model },
      // The plan keeps the message as its goal, so phase 1 gets only what came with it.
      { text: messageWith("", parts).trim(), images: pictures() },
      draft.message.trim(),
    );

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const act = {
        "⌘o": () => (recent.length > 0 ? folderButton.current?.click() : browse()),
        "⇧⌘o": props.onResume,
        "⌘l": draft.focus,
        "⌘t": () => {
          if (draft.starting || folder === null) return;
          if (place.noWorktree === undefined) return pickWhere(place.where === "worktree" ? "folder" : "worktree");
          setError(`No new worktree here: ${place.noWorktree}`);
        },
      }[pressed(e, mac)];
      if (covered || !act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <section className="kd-home" aria-label="New session">
      {/* The chat's own column, so the sky and the message box look and move as they do in an empty session. */}
      <div className="kd-column" data-empty data-opened="">
        <EmptySky
          cwd={folder}
          folder={state}
          draft={draft.message}
          loaded
          start={draft.from ? `${draft.from.verb} ${draft.from.name}` : undefined}
          inWorktree={place.where === "worktree"}
        />
        <Composer
          oneLine={false}
          value={draft.message}
          onChange={draft.setMessage}
          onSend={send}
          onEscape={() => false}
          // What is written while a session starts would go with the message it takes.
          disabled={draft.starting}
          placeholder={folder === null ? "Describe a task" : undefined}
          held={folder === null || nothing}
          errors={draft.error ? [draft.error] : []}
          queued={[]}
          onSendNow={() => undefined}
          onDelete={() => undefined}
          commands={[]}
          history={[]}
          attachments={images.attachments}
          onAttach={(files) => !draft.starting && void images.attach(files)}
          onRemoveAttachment={images.remove}
          onReplaceAttachment={(id, file) => void images.replace(id, file)}
          focusSignal={draft.focusSignal}
          mac={mac}
          note={
            folder !== null && (
              // There before its words are, so a screen reader hears them when they come.
              <div className="kd-home-said" role="status">
                {state?.worktree && (
                  <Suspense fallback={null}>
                    <WorktreeNote
                      folder={folder}
                      offer={state.worktree}
                      where={place.where}
                      wanted={place.wanted}
                      changes={state}
                      busy={props.busy}
                      mac={mac}
                      onPick={() => pickWhere("worktree")}
                    />
                  </Suspense>
                )}
              </div>
            )
          }
          tools={
            <div className="kd-home-tools">
              <FolderMenu
                mac={mac}
                folder={folder}
                recent={recent}
                now={props.now}
                button={folderButton}
                onPick={pick}
                onBrowse={browse}
                onResume={props.onResume}
              />
              <Picks draft={draft} defaultModel={props.defaultModel} />
              <WhereMenu
                folder={folder}
                disabled={draft.starting}
                where={place.where}
                coordinator={state?.coordinator}
                noWorktree={place.noWorktree}
                onWhere={pickWhere}
                read={props.openPlans}
                onError={setError}
                onRun={(file) => void run((at) => props.onRunPlan(at, first(), file))}
                written={draft.message.trim() !== ""}
                onNew={() => folder !== null && newPlan(folder)}
              />
            </div>
          }
        />
        {draft.from ? (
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
        ) : (
          <EmptyMore
            folder={state}
            error={error}
            onStarter={(text) => {
              if (draft.starting) return;
              draft.setMessage(text);
              draft.focus();
            }}
            onReview={() => void run(props.onReview)}
            onContinue={props.onContinue}
          />
        )}
      </div>
    </section>
  );
}
