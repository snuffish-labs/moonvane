import type { SlashCommandInfo } from "@moonvane/core/protocol";
import {
  createTriggerMenuController,
  type TextEditorAdapter,
  type TriggerDefinition,
  TriggerMenu,
  TriggerMenuContent,
  type TriggerMenuController,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  type TriggerMenuSelectDetails,
  TriggerMenuStatus,
} from "@ui-sdk/react/trigger-menu";
import {
  type ClipboardEvent,
  type ComponentType,
  type DragEvent,
  type KeyboardEvent as KeyEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { systemText } from "../../shared/key-map.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { useKeys } from "../bound-keys.js";
import { ranked } from "../fuzzy.js";
import { ChatMark } from "../help/ChatMark.js";
import { isMac } from "../keys.js";
import type { ComposerCodeEditorProps } from "./ComposerCodeEditor.js";
import { FileChip } from "./FileChip.js";
import { hasCodeSnippet, insideOpenFence } from "./fences.js";
import { mentionOf, type NamedFile } from "./file-names.js";
import { type Attachment, dataUrl, isImage } from "./images.js";
import { slideOut } from "./motion.js";
import { NoteCard } from "./NoteCard.js";
import type { AttachedNote } from "./notes.js";
import { PastedImage } from "./PastedImage.js";
import { type ReadFiles, useFileNames } from "./use-file-names.js";
import type { FilesInBox } from "./use-files.js";

/** Lazy-loaded ProseMirror editor for inline/fenced code snippets so ProseMirror stays out of the initial paint chunk. */
let cachedRichEditor: ComponentType<ComposerCodeEditorProps> | null = null;
let pendingRichEditor: Promise<ComponentType<ComposerCodeEditorProps>> | null = null;
function loadRichEditor(): Promise<ComponentType<ComposerCodeEditorProps>> {
  if (cachedRichEditor) return Promise.resolve(cachedRichEditor);
  if (!pendingRichEditor) {
    pendingRichEditor = import("./ComposerCodeEditor.js").then((mod) => {
      cachedRichEditor = mod.default;
      return mod.default;
    });
  }
  return pendingRichEditor;
}

/**
 * The commands a `/token` typed in the box could mean, matched fuzzily and best first (decision 0018),
 * so `/cr` finds code-review.
 */
export function matchCommands(value: string, commands: readonly SlashCommandInfo[]): SlashCommandInfo[] {
  const query = /^\/(\S*)$/.exec(value)?.[1];
  if (query === undefined) return [];
  return ranked(commands, query, (c) => c.name);
}

/**
 * The `/` trigger: wherever a word starts, so in the middle of a message too. It lists no items of its own, so ↑ and ↓ step through the rows the menu
 * draws (`matchCommands`), in their order; with items, they stepped through its own matches, in another order and past
 * the rows the menu drew (issue 377). Those rows are already the fuzzy matches, so it filters none of them out.
 */
const SLASH: TriggerDefinition[] = [{ char: "/", boundary: "word", pattern: /\S/, maxLength: 200, filter: false }];

/** The `@` trigger, for the session's files, which the menu draws itself as it does the commands. */
const AT: TriggerDefinition[] = [
  {
    char: "@",
    boundary: "word",
    pattern: /\S/,
    maxLength: 200,
    filter: false,
    insert: ({ value }) => `${mentionOf(value)} `,
  },
];
/** What is typed after an `@` that starts a word: Claude Code takes no other for a file's name. */
const NAMING = /(?:^|\s)@(\S*)$/;

/** A menu with nothing in it would keep Enter from sending, and one that lists nothing would keep Escape. */
const NO_TRIGGERS: TriggerDefinition[] = [];
/** `before` is the text up to the caret. In a shell line and in an open ``` block, `/` starts a path. */
function triggersFor(before: string, commands: readonly SlashCommandInfo[]): TriggerDefinition[] {
  const word = /\/\S*$/.exec(before)?.[0];
  return word !== undefined && matchCommands(word, commands).length > 0 ? SLASH : NO_TRIGGERS;
}

const MENU_KEYS = ["ArrowUp", "ArrowDown", "Tab", "Escape", "Enter"];

const plain = (e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }) =>
  !(e.shiftKey || e.altKey || e.ctrlKey || e.metaKey);

const isOptionEnter = (e: KeyEvent) =>
  e.key === "Enter" && e.altKey && !(e.shiftKey || e.ctrlKey || e.metaKey) && !e.repeat;

/**
 * Arrow Up on the box's first line steps back through the messages the user sent, Arrow Down on its last line steps
 * forward and, past the newest, brings back what they were typing. Like a shell.
 */
function useRecall(history: readonly string[], value: string, show: (text: string) => void) {
  const recall = useRef<{ index: number; draft: string } | null>(null);
  const back = () => {
    const index = (recall.current?.index ?? history.length) - 1;
    const text = history[index];
    if (text === undefined) return;
    recall.current = { index, draft: recall.current?.draft ?? value };
    show(text);
  };
  const forward = (from: { index: number; draft: string }) => {
    const index = from.index + 1;
    const text = history[index];
    recall.current = text === undefined ? null : { ...from, index };
    show(text ?? from.draft);
  };
  const step = (e: KeyEvent<HTMLTextAreaElement>): boolean => {
    const box = e.currentTarget;
    if (!plain(e) || history.length === 0 || box.selectionStart !== box.selectionEnd) return false;
    if (e.key === "ArrowUp" && !box.value.slice(0, box.selectionStart).includes("\n")) {
      back();
      return true;
    }
    if (e.key === "ArrowDown" && recall.current && !box.value.slice(box.selectionEnd).includes("\n")) {
      forward(recall.current);
      return true;
    }
    return false;
  };
  const stepUp = (): boolean => {
    if (history.length === 0) return false;
    back();
    return true;
  };
  const stepDown = (): boolean => {
    if (!recall.current) return false;
    forward(recall.current);
    return true;
  };
  return { step, stepUp, stepDown, forget: () => (recall.current = null) };
}

interface WaitingNotes {
  notes: readonly AttachedNote[];
  lit: string | null;
  setLit: (id: string | null) => void;
  remove: (id: string) => void;
}

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string) => void;
  /** Asks what stands in the box on the side, outside the conversation; `waits` while Claude still answers the last. */
  aside?: { ask: (question: string) => void; waits: boolean } | undefined;
  /** Escape in the box: true when it stopped the turn, else Escape leaves the box (decision 0016). */
  onEscape: () => boolean;
  disabled: boolean;
  /** Nothing can be sent yet, though it can be written: home has no folder. */
  held?: boolean;
  placeholder?: string | undefined;
  /** Stands in the hints' place, beside Send: home's folder, mode and model. */
  tools?: ReactNode;
  /** What Send is called where it does something else, as home's Open on claude.ai and Send instead while something waits. */
  send?: ReactNode;
  /** Stands in the hints' place while Send does more than send. */
  hint?: string | undefined;
  /** Under the tools and Send: what home says of where the session goes. */
  note?: ReactNode;
  /** Over the text: what the message starts from, as home's template. It can go alone, and makes a `!` line a message. */
  from?: ReactNode;
  /** Something waits on the user over the box: it goes to one line, without its hints. */
  oneLine: boolean;
  /** Why an image or a request didn't go through, over the box. */
  errors: readonly string[];
  /** Messages sent while Claude works, oldest first, waiting over the box for the turn to end. */
  queued: readonly { id: string; text: string; held?: true | undefined }[];
  /** When set, the phase's handoff is held until the queued messages are answered. */
  holdingPhase?: number | null;
  /** What the queued messages wait for, where that isn't Claude: your answer on the folder's settings, or the start. */
  queueWaits?: "answer" | "start" | undefined;
  /** Says over the box that Claude Code starts, while it does. */
  starting?: ReactNode;
  /** Send now on a queued message: it goes into the running turn instead of after it. Null while nobody can take it. */
  onSendNow: ((id: string) => void) | null;
  /** Delete on a queued message: it is never sent. */
  onDelete: (id: string) => void;
  /** Slash commands and skills for the `/` menu. */
  commands: readonly SlashCommandInfo[];
  /** Messages the user sent, oldest first. */
  history: readonly string[];
  /** Pasted images waiting to go with the next message (`useAttachments`). */
  attachments: readonly Attachment[];
  onAttach: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  /** Puts the image drawn on a pasted one in its place. */
  onReplaceAttachment: (id: string, file: File) => void;
  /** Notes on parts of the conversation, waiting to go with the next message; `lit` is the one you point at. */
  notes?: WaitingNotes | undefined;
  /** Files waiting to go with the next message, by their paths (`useFiles`); without it, the box takes only images. */
  files?: FilesInBox | undefined;
  /** The files `@` finds, read each time one is typed; without it, `@` lists nothing. The same function while the folder is. */
  readFiles?: ReadFiles | undefined;
  /** Changes when the box should take focus with the caret at the end (⌘L); 0 never focuses. */
  focusSignal: number;
  mac?: boolean;
}

function Hint(props: { shell: boolean; bare: boolean; files: boolean; says: string | undefined }) {
  const { shell, bare, files, says } = props;
  return (
    <div className="kd-composer-hint">
      {shell ? (
        <span>Shell mode. Runs in the session folder, and Claude sees the output.</span>
      ) : says ? (
        <span>{says}</span>
      ) : (
        <>
          <span>/ commands</span>
          {bare && <span>! shell</span>}
          <span className="kd-composer-hint-wide">↑ earlier messages</span>
          <span>{files ? "paste or drop files" : "paste images"}</span>
        </>
      )}
    </div>
  );
}

/**
 * The `/` menu: the names, and beside them the highlighted command in full (board `CT-slash`). A row says all of it too,
 * for a menu too narrow for both (`CT-slash-narrow`) and for screen readers, so what stands beside the names is hidden
 * from them.
 */
function SlashMenu(props: { query: string; commands: readonly SlashCommandInfo[]; highlighted: string | null }) {
  const matches = matchCommands(`/${props.query}`, props.commands);
  // The menu highlights its first row, and says so only once the rows are drawn.
  const picked = matches.find((c) => c.name === props.highlighted) ?? matches[0];
  return (
    <>
      <TriggerMenuList className="kd-menu-list" aria-label="Slash commands">
        {matches.map((c) => (
          <TriggerMenuItem key={c.name} value={c.name} label={c.name} className="kd-menu-item">
            <span className="kd-menu-name">/{c.name}</span>
            {c.argumentHint && <span className="kd-menu-hint">{c.argumentHint}</span>}
            {c.description && <span className="kd-menu-desc">{c.description}</span>}
          </TriggerMenuItem>
        ))}
      </TriggerMenuList>
      {/* Every match is here and only the highlighted one shows, so the menu's height doesn't follow the highlight. */}
      <div className="kd-menu-picked" aria-hidden="true">
        {matches.map((c) => (
          <div key={c.name} className="kd-menu-whole" data-picked={c === picked || undefined}>
            <p className="kd-menu-picked-name">/{c.name}</p>
            {c.argumentHint && <p className="kd-menu-picked-hint">{c.argumentHint}</p>}
            {c.description && <p className="kd-menu-picked-desc">{c.description}</p>}
          </div>
        ))}
      </div>
    </>
  );
}

/** The `@` menu: a line for each file, with the folder it is in (board `CT-files`). */
function FileMenu({ files }: { files: readonly NamedFile[] }) {
  return (
    <TriggerMenuList className="kd-menu-list kd-menu-files" aria-label="Files">
      {files.map((f) => (
        <TriggerMenuItem key={f.path} value={f.path} label={f.path} className="kd-ctx-item" title={f.path}>
          <span className="kd-menu-file">{f.name}</span>
          <span className="kd-menu-file-at">{f.at}</span>
          {(f.changed || f.isFolder) && (
            <span className="kd-menu-file-is">{f.changed ? "changed here" : "folder"}</span>
          )}
        </TriggerMenuItem>
      ))}
    </TriggerMenuList>
  );
}

/** Something goes with the message besides its words. */
const carries = ({ attachments, notes, files }: ComposerProps) =>
  attachments.length > 0 || Boolean(notes?.notes.length) || Boolean(files?.files.length);

/** True when a drop carries only folders, which belong to FolderDrop rather than file attachments. */
function isDirectoryDrop(dt: DataTransfer): boolean {
  const items = Array.from(dt.items ?? []).filter((item) => item.kind === "file");
  return items.length > 0 && items.every((item) => item.webkitGetAsEntry?.()?.isDirectory === true);
}

/** Pasted, dropped or picked files: images wait as pictures, the rest by their paths, where the box takes files. */
function attachAll(props: ComposerProps, list: FileList | readonly File[] | null | undefined): boolean {
  if (props.disabled) return false;
  const all = Array.from(list ?? []);
  const images = all.filter(isImage);
  const others = props.files ? all.filter((f) => !isImage(f)) : [];
  if (images.length) props.onAttach(images);
  if (others.length) void props.files?.attach(others);
  return images.length + others.length > 0;
}

/** Attach files in the foot: the system's file picker, for one file or several. */
function AttachButton(props: ComposerProps & { disabled: boolean; iconOnly?: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      {props.iconOnly ? (
        <Button
          variant="quiet"
          aria-label="Attach files"
          title="Attach files"
          disabled={props.disabled}
          onClick={() => picker.current?.click()}
        >
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-composer-attach-icon">
            <path d="M13.5 7.2 7.6 13a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3L6 11.2a1.2 1.2 0 0 1-1.7-1.7l5.4-5.4" />
          </svg>
        </Button>
      ) : (
        <Button variant="quiet" disabled={props.disabled} onClick={() => picker.current?.click()}>
          Attach files
        </Button>
      )}
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        aria-label="Files to attach"
        onChange={(e) => {
          attachAll(props, e.currentTarget.files);
          // Picking the same file again after removing it is a change too.
          e.currentTarget.value = "";
        }}
      />
    </>
  );
}

const canSend = (props: ComposerProps) =>
  !props.disabled && !props.held && (props.value.trim() !== "" || carries(props) || Boolean(props.from));

/** Under the text: the notes, then the pasted images, then the files, each with × to remove it. */
function Attachments(props: ComposerProps) {
  const { notes } = props;
  return (
    <div className="kd-attachments">
      {notes && notes.notes.length > 0 && (
        <ul className="kd-notes" aria-label="Notes">
          {notes.notes.map((note, i) => (
            <NoteCard
              key={note.id}
              n={i + 1}
              note={note}
              folded
              data-lit={note.id === notes.lit || undefined}
              onPointerEnter={() => notes.setLit(note.id)}
              onPointerLeave={() => notes.setLit(null)}
              onFocus={() => notes.setLit(note.id)}
              onBlur={() => notes.setLit(null)}
            >
              <Button variant="quiet" aria-label={`Remove note ${i + 1}`} onClick={() => notes.remove(note.id)}>
                ×
              </Button>
            </NoteCard>
          ))}
        </ul>
      )}
      {props.attachments.map((a, i) => (
        <span key={a.id} className="kd-attachment">
          <PastedImage
            src={dataUrl(a)}
            alt={`Pasted image ${i + 1}`}
            onDrawn={(file) => props.onReplaceAttachment(a.id, file)}
          />
          <Button
            variant="quiet"
            aria-label={`Remove pasted image ${i + 1}`}
            onClick={() => props.onRemoveAttachment(a.id)}
          >
            ×
          </Button>
        </span>
      ))}
      {props.files?.files.map((f) => (
        <FileChip key={f.path} path={f.path} size={f.size} onRemove={() => props.files?.remove(f.path)} />
      ))}
    </div>
  );
}

/** Under the text: the hints, or what stands in their place, and Send. */
function Foot(props: {
  tools: ReactNode;
  attach: ReactNode;
  hint: ReactNode;
  aside: ReactNode;
  send: ReactNode;
  disabled: boolean;
  onSend: () => void;
}) {
  return (
    <div className="kd-composer-foot">
      {props.attach || props.tools ? (
        <div className="kd-composer-lead">
          {props.attach}
          {props.tools ?? props.hint}
        </div>
      ) : (
        props.hint
      )}
      {props.aside && <div className="kd-composer-aside">{props.aside}</div>}
      <Button variant="primary" kbd="↵" disabled={props.disabled} onClick={props.onSend}>
        {props.send}
      </Button>
    </div>
  );
}

/** What a waiting message waits for. One kept from before MoonVane closed waits for you, and holds no handoff. */
function queuedLabel(
  held: true | undefined,
  waits: ComposerProps["queueWaits"],
  holdingPhase: number | null | undefined,
): string {
  if (held) return "Not sent yet";
  if (waits === "answer") return "Queued, goes in once you answer";
  if (waits === "start") return "Queued, goes in when Claude Code is ready";
  if (holdingPhase != null) return `Queued · Phase ${holdingPhase} handoff waits until Claude answers this`;
  return "Queued, goes in when Claude finishes";
}

/** There while a message waits, so the first one slides out of the box. */
function Queued(props: {
  messages: ComposerProps["queued"];
  waits: ComposerProps["queueWaits"];
  onSendNow: ComposerProps["onSendNow"];
  holdingPhase?: number | null | undefined;
  onDelete: (id: string) => void;
}) {
  const ref = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (ref.current) slideOut(ref.current);
  }, []);
  const { onSendNow } = props;
  const holding = props.holdingPhase != null;
  return (
    <ul ref={ref} className="kd-queued" aria-label="Queued messages">
      {props.messages.map((q) => (
        <ContextMenu
          key={q.id}
          render={<li />}
          top={{ kind: "none", label: "Your queued message" }}
          groups={[
            ...(onSendNow ? [[{ label: "Send now", onSelect: () => onSendNow(q.id) }]] : []),
            [{ label: "Delete", destructive: true, onSelect: () => props.onDelete(q.id) }],
          ]}
        >
          <span className="kd-queued-text">
            <span className="kd-queued-label" data-holding={(holding && !q.held) || undefined}>
              {queuedLabel(q.held, props.waits, props.holdingPhase)}
            </span>
            {/* Only a message of images has no text. */}
            <span className="kd-queued-words">{q.text || "Pasted images"}</span>
          </span>
          <Button variant="quiet" onClick={() => props.onDelete(q.id)}>
            Delete
          </Button>
          {onSendNow && (
            <Button variant="secondary" onClick={() => onSendNow(q.id)}>
              Send now
            </Button>
          )}
        </ContextMenu>
      ))}
    </ul>
  );
}

/** What the box lists for the word before the caret: files after an `@`, commands after a `/`. */
function useLists(
  { commands, readFiles }: ComposerProps,
  menu: TriggerMenuController,
  before: string,
  shell: boolean,
  box: RefObject<HTMLElement | null>,
) {
  const words = !shell && !insideOpenFence(before);
  const { found, problems } = useFileNames(words ? NAMING.exec(before)?.[1] : undefined, readFiles);
  const finds = found.length > 0;
  // The menu looks for its trigger as you type, and the files may come after that.
  useEffect(() => {
    if (finds) menu.setOpen(true);
  }, [menu, finds]);
  const naming = !finds && words && triggersFor(before, commands) === SLASH;
  const listed = commands.length > 0;
  const lists = useRef(naming);
  lists.current = naming;
  // On New session they come once Claude Code runs, which can be after the `/` was typed.
  useEffect(() => {
    if (listed && lists.current && box.current === document.activeElement) menu.setOpen(true);
  }, [menu, listed, box]);
  const triggers = finds ? AT : naming ? SLASH : NO_TRIGGERS;
  return { triggers, named: found, problems };
}

function useRichEditor(value: string, shell: boolean) {
  const [RichEditor, setRichEditor] = useState<ComponentType<ComposerCodeEditorProps> | null>(() => cachedRichEditor);
  const [adapter, setAdapter] = useState<TextEditorAdapter | undefined>(undefined);
  const [active, setActive] = useState(() => hasCodeSnippet(value));
  const [before, setBefore] = useState("");
  const wants = !shell && (active || value.includes("`"));

  useEffect(() => {
    if (!wants || RichEditor !== null) return;
    let alive = true;
    void loadRichEditor().then((Comp) => {
      if (alive) setRichEditor(() => Comp);
    });
    return () => {
      alive = false;
    };
  }, [wants, RichEditor]);

  const preload = () => {
    if (RichEditor === null) void loadRichEditor().then((Comp) => setRichEditor(() => Comp));
  };
  const activate = () => {
    setActive(true);
    preload();
  };
  return {
    RichEditor,
    useRich: wants && RichEditor !== null,
    adapter,
    setAdapter,
    before,
    setBefore,
    preload,
    activate,
  };
}

function useComposerKeys(opts: {
  menu: TriggerMenuController;
  menuOpen: RefObject<boolean>;
  recall: ReturnType<typeof useRecall>;
  sendable: boolean;
  aside: ComposerProps["aside"];
  onChange: (value: string) => void;
  onEscape: () => boolean;
  send: () => void;
  askAside: () => void;
}) {
  const { menu, menuOpen, recall, sendable, aside, onChange, onEscape, send, askAside } = opts;
  const onEnter = (e: KeyEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const newline = e.ctrlKey || e.metaKey;
    if (!newline && insideOpenFence(el.value.slice(0, el.selectionStart))) return;
    e.preventDefault();
    if (newline) {
      el.setRangeText("\n", el.selectionStart, el.selectionEnd, "end");
      onChange(el.value);
    } else if (sendable && !e.repeat) {
      send();
    }
  };
  const onAnyEnter = (e: KeyEvent<HTMLTextAreaElement>) => {
    if (aside && isOptionEnter(e)) {
      e.preventDefault();
      askAside();
    } else if (!e.shiftKey && !e.altKey) {
      onEnter(e);
    }
  };
  const onMenuKey = (e: KeyEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
    menu.close();
    onEnter(e);
  };
  return (e: KeyEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (menuOpen.current && MENU_KEYS.includes(e.key)) return onMenuKey(e);
    if (e.defaultPrevented) return;
    if (recall.step(e)) e.preventDefault();
    else if (e.key === "Escape" && onEscape()) e.preventDefault();
    else if (e.key === "Enter") onAnyEnter(e);
  };
}

function ComposerField(props: {
  rich: ReturnType<typeof useRichEditor>;
  value: string;
  shell: boolean;
  disabled: boolean;
  placeholder: string;
  focusSignal: number;
  handoff: RefObject<{ caret: number; focused: boolean }>;
  box: RefObject<HTMLTextAreaElement | null>;
  richBox: RefObject<HTMLElement | null>;
  menuOpen: RefObject<boolean>;
  recall: ReturnType<typeof useRecall>;
  sendable: boolean;
  aside: ComposerProps["aside"];
  onChange: (value: string) => void;
  onSend: () => void;
  askAside: () => void;
  onEscape: () => boolean;
  onKey: (e: KeyEvent<HTMLTextAreaElement>) => void;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  onAttachFiles: (files: FileList | null | undefined) => boolean;
  onMenuModEnter: () => void;
  setCaret: (pos: number) => void;
}) {
  const { rich, value, shell, disabled, placeholder, focusSignal, handoff, box, richBox, menuOpen, recall } = props;
  if (rich.useRich && rich.RichEditor) {
    return (
      <rich.RichEditor
        value={value}
        shell={shell}
        disabled={disabled}
        placeholder={placeholder}
        focusSignal={focusSignal}
        initialCaret={handoff.current.caret}
        autoFocus={handoff.current.focused}
        boxRef={richBox}
        isMenuOpen={() => menuOpen.current}
        onAdapter={rich.setAdapter}
        onChange={(next) => {
          recall.forget();
          props.onChange(next);
        }}
        onBeforeCaret={rich.setBefore}
        onSend={() => {
          if (!props.sendable) return false;
          props.onSend();
          return true;
        }}
        onAside={() => {
          if (!props.aside || props.aside.waits) return false;
          props.askAside();
          return true;
        }}
        onEscape={props.onEscape}
        onRecallUp={recall.stepUp}
        onRecallDown={recall.stepDown}
        onAttachFiles={props.onAttachFiles}
        onMenuModEnter={props.onMenuModEnter}
      />
    );
  }
  return (
    <TriggerMenuInput
      ref={box}
      data-view-focus
      rows={1}
      className="kd-composer-box"
      aria-label="Message Claude"
      placeholder={placeholder}
      value={value}
      disabled={disabled}
      onFocus={rich.preload}
      onChange={(e) => {
        recall.forget();
        const next = e.target.value;
        const pos = e.target.selectionStart;
        props.setCaret(pos);
        handoff.current = { caret: pos, focused: e.target === document.activeElement };
        if (next.includes("`")) rich.activate();
        props.onChange(next);
      }}
      onKeyDown={props.onKey}
      onPaste={props.onPaste}
    />
  );
}

/** Selects a menu item, sending right away when plain Enter confirms a command typed in full. */
function handleMenuSelect(name: string, details: TriggerMenuSelectDetails, send: () => void) {
  const key = details.event instanceof KeyboardEvent ? details.event : null;
  if (key?.key === "Enter" && plain(key) && name === details.match.query) {
    details.preventDefault();
    send();
  }
}

function ComposerFoot(props: {
  composer: ComposerProps;
  shell: boolean;
  bare: boolean;
  aside: ComposerProps["aside"];
  mac: boolean;
  sendable: boolean;
  askAside: () => void;
  onSend: () => void;
}) {
  const { composer, shell, bare, aside, mac, sendable, askAside, onSend } = props;
  const attach = composer.files && (
    <AttachButton {...composer} disabled={composer.disabled} iconOnly={composer.tools !== undefined} />
  );
  const asideBtn = aside && (
    <Button variant="quiet" kbd={systemText("⌥↵", mac)} disabled={aside.waits} onClick={askAside}>
      Ask on the side
    </Button>
  );
  return (
    <Foot
      tools={composer.tools}
      attach={attach}
      hint={<Hint shell={shell} bare={bare} files={composer.files !== undefined} says={composer.hint} />}
      aside={asideBtn}
      send={shell ? "Run" : (composer.send ?? "Send")}
      disabled={!sendable}
      onSend={onSend}
    />
  );
}

/**
 * The message box, in a band on your colour under the chat. Enter and Send send, Shift+Enter or ⌘/Ctrl+Enter adds a line, and so does Enter inside an open ```
 * block. `/` at the start of a word opens the command menu and `@` the files'; `!` at the start runs the line in the session's shell,
 * unless an image or a note is attached.
 */
export function Composer(props: ComposerProps) {
  const {
    placeholder = "Message Claude",
    value,
    onChange,
    onSend,
    onEscape,
    disabled,
    commands,
    history,
    mac = isMac(),
  } = props;
  const chips = useKeys(mac);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const richBox = useRef<HTMLElement | null>(null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const menuOpen = useRef(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [menu] = useState(createTriggerMenuController);
  const [caret, setCaret] = useState(0);
  const handoff = useRef<{ caret: number; focused: boolean }>({ caret: 0, focused: false });

  const bare = !carries(props);
  const shell = bare && !props.from && /^\s*!/.test(value);
  const rich = useRichEditor(value, shell);
  const activeBox = rich.useRich ? richBox : box;

  const recall = useRecall(history, value, (text) => {
    onChange(text);
    requestAnimationFrame(() => box.current?.setSelectionRange(text.length, text.length));
  });
  const send = () => {
    recall.forget();
    onSend(value);
  };
  const sendable = canSend(props);
  const { triggers, named, problems } = useLists(
    props,
    menu,
    rich.useRich ? rich.before : value.slice(0, caret),
    shell,
    activeBox,
  );

  useEffect(() => {
    if (rich.useRich || props.focusSignal === 0) return;
    const el = box.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [props.focusSignal, rich.useRich]);

  const aside = shell || disabled ? undefined : props.aside;
  const askAside = () => {
    if (!aside || aside.waits) return;
    recall.forget();
    aside.ask(value);
  };
  const onKey = useComposerKeys({
    menu,
    menuOpen,
    recall,
    sendable,
    aside,
    onChange,
    onEscape,
    send,
    askAside,
  });

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (attachAll(props, e.clipboardData.files) && !e.clipboardData.getData("text/plain")) e.preventDefault();
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!disabled && !isDirectoryDrop(e.dataTransfer) && attachAll(props, e.dataTransfer.files)) e.preventDefault();
  };
  const editorProp = rich.useRich && rich.adapter ? { editor: rich.adapter } : {};

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping files is a pointer shortcut; pasting and Attach files do the same from the keyboard.
    <div className="kd-composer" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      {props.starting}
      {[...props.errors, ...problems].map((error) => (
        <p key={error} className="kd-stage-alert" role="alert">
          {error}
        </p>
      ))}
      {props.queued.length > 0 && (
        <Queued
          messages={props.queued}
          waits={props.queueWaits}
          holdingPhase={props.holdingPhase}
          onSendNow={props.onSendNow}
          onDelete={(id) => {
            props.onDelete(id);
            activeBox.current?.focus();
          }}
        />
      )}
      <div
        ref={setFrame}
        className="kd-composer-frame"
        data-shell={shell || undefined}
        data-line={(props.oneLine && !shell && bare) || undefined}
      >
        <TriggerMenu
          controller={menu}
          {...editorProp}
          triggers={triggers}
          onSelect={(name, details) => handleMenuSelect(name, details, send)}
          onHighlight={setHighlighted}
          onOpenChange={(open) => {
            menuOpen.current = open;
            if (!open) setHighlighted(null);
          }}
        >
          {props.from}
          <div className="kd-composer-row">
            <ComposerField
              rich={rich}
              value={value}
              shell={shell}
              disabled={disabled}
              placeholder={placeholder}
              focusSignal={props.focusSignal}
              handoff={handoff}
              box={box}
              richBox={richBox}
              menuOpen={menuOpen}
              recall={recall}
              sendable={sendable}
              aside={aside}
              onChange={onChange}
              onSend={send}
              askAside={askAside}
              onEscape={onEscape}
              onKey={onKey}
              onPaste={onPaste}
              onAttachFiles={(files) => attachAll(props, files)}
              onMenuModEnter={() => menu.close()}
              setCaret={setCaret}
            />
            <ChatMark part="chat.message" />
            {!value && <Kbd keys={chips("session.message")} />}
          </div>
          <div className="kd-sr-only">
            <TriggerMenuStatus />
          </div>
          <TriggerMenuContent className="kd-menu" anchor={frame} side="top" align="start" sideOffset={8}>
            {(state) =>
              state.trigger === "@" ? (
                <FileMenu files={named} />
              ) : (
                <SlashMenu query={state.query} commands={commands} highlighted={highlighted} />
              )
            }
          </TriggerMenuContent>
        </TriggerMenu>
        {!bare && <Attachments {...props} />}
        <ComposerFoot
          composer={props}
          shell={shell}
          bare={bare}
          aside={aside}
          mac={mac}
          sendable={sendable}
          askAside={askAside}
          onSend={() => {
            send();
            activeBox.current?.focus();
          }}
        />
        {props.note}
      </div>
    </div>
  );
}
