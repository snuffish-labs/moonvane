import type { SlashCommandInfo } from "@kladler/core/protocol";
import {
  type TriggerDefinition,
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  type TriggerMenuSelectDetails,
  TriggerMenuStatus,
} from "@ui-sdk/react/trigger-menu";
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent as KeyEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { insideOpenFence } from "./fences.js";
import { type Attachment, dataUrl, imageFiles } from "./images.js";
import { PastedImage } from "./PastedImage.js";

const MENU_MAX = 8;

/** The commands a `/token` typed at the start of the box could mean: prefix matches first, then the rest. */
export function matchCommands(value: string, commands: readonly SlashCommandInfo[]): SlashCommandInfo[] {
  const query = /^\/(\S*)$/.exec(value)?.[1]?.toLowerCase();
  if (query === undefined) return [];
  const starts = commands.filter((c) => c.name.toLowerCase().startsWith(query));
  const inside = query ? commands.filter((c) => !starts.includes(c) && c.name.toLowerCase().includes(query)) : [];
  return [...starts, ...inside].slice(0, MENU_MAX);
}

/** The `/` trigger: at the start of the box, matching the names `matchCommands` lists. */
function slashTrigger(commands: readonly SlashCommandInfo[]): TriggerDefinition[] {
  return [
    {
      char: "/",
      boundary: "start",
      pattern: /\S/,
      maxLength: 200,
      items: commands.map((c) => ({ value: c.name, label: c.name })),
      filter: (item, query) => item.label.toLowerCase().includes(query.toLowerCase()),
    },
  ];
}

const plain = (e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }) =>
  !(e.shiftKey || e.altKey || e.ctrlKey || e.metaKey);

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
  return { step, forget: () => (recall.current = null) };
}

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string) => void;
  /** Escape in the box: true when it stopped the turn, else Escape leaves the box (decision 0016). */
  onEscape: () => boolean;
  disabled: boolean;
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
  /** Changes when the box should take focus with the caret at the end (⌘L); 0 never focuses. */
  focusSignal: number;
}

/**
 * The message box. Enter sends, Shift+Enter or ⌘/Ctrl+Enter adds a line, and so does Enter inside an open ```
 * block. `/` at the start opens the command menu; `!` at the start runs the line in the session's shell.
 */
export function Composer(props: ComposerProps) {
  const { value, onChange, onSend, onEscape, disabled, commands, history, attachments, onAttach } = props;
  const box = useRef<HTMLTextAreaElement>(null);
  // The menu lines up with the box itself, so it needs the element in state, not only in the ref.
  const [anchor, setAnchor] = useState<HTMLTextAreaElement | null>(null);
  const boxRef = useCallback((el: HTMLTextAreaElement | null) => {
    box.current = el;
    setAnchor(el);
  }, []);
  // A ref, not state: the menu's own key handler may close it before ours runs in the same event.
  const menuOpen = useRef(false);
  const triggers = useMemo(() => slashTrigger(commands), [commands]);
  const recall = useRecall(history, value, (text) => {
    onChange(text);
    // Once React has written the value: the caret at the end, like a shell.
    requestAnimationFrame(() => box.current?.setSelectionRange(text.length, text.length));
  });
  const send = () => {
    recall.forget();
    onSend(value);
  };
  const shell = /^\s*!/.test(value);

  useEffect(() => {
    const el = box.current;
    if (!el || props.focusSignal === 0) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [props.focusSignal]);

  // The box grows with its text; CSS caps it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the height follows the value React just wrote.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);

  const onSelect = (name: string, details: TriggerMenuSelectDetails) => {
    const key = details.event instanceof KeyboardEvent ? details.event : null;
    // Enter on a name typed in full sends it; Tab always completes.
    if (key?.key === "Enter" && plain(key) && name === details.match.query) {
      details.preventDefault();
      send();
    }
  };

  // An Escape that stopped nothing goes on to the window, which leaves the box (decision 0016).
  const onEscapeKey = (e: KeyEvent<HTMLTextAreaElement>) => {
    if (onEscape()) e.preventDefault();
  };

  const onKey = (e: KeyEvent<HTMLTextAreaElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (menuOpen.current && ["ArrowUp", "ArrowDown", "Tab", "Escape", "Enter"].includes(e.key)) return;
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && recall.step(e)) {
      e.preventDefault();
    } else if (e.key === "Escape") {
      onEscapeKey(e);
    } else if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
      onEnter(e);
    }
  };

  const onEnter = (e: KeyEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const newline = e.ctrlKey || e.metaKey;
    if (!newline && insideOpenFence(el.value.slice(0, el.selectionStart))) return;
    e.preventDefault();
    if (newline) {
      // Browsers add no line break for ⌘/Ctrl+Enter, so put one at the caret.
      el.setRangeText("\n", el.selectionStart, el.selectionEnd, "end");
      onChange(el.value);
    } else if (value.trim() || attachments.length) {
      send();
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = imageFiles(e.clipboardData);
    if (!files.length) return;
    // A copied web page carries text too: that pastes as usual, and its images attach.
    if (!e.clipboardData.getData("text/plain")) e.preventDefault();
    onAttach(files);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const files = imageFiles(e.dataTransfer);
    if (!files.length) return;
    e.preventDefault();
    onAttach(files);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping images is a pointer shortcut; pasting does the same from the keyboard.
    <div className="kd-composer" data-shell={shell || undefined} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      {attachments.length > 0 && (
        <div className="kd-thumbs">
          {attachments.map((a, i) => (
            <span key={a.id} className="kd-attachment">
              <PastedImage
                src={dataUrl(a)}
                alt={`Pasted image ${i + 1}`}
                onDrawn={(file) => props.onReplaceAttachment(a.id, file)}
              />
              <button
                type="button"
                className="kd-attachment-remove"
                aria-label={`Remove pasted image ${i + 1}`}
                onClick={() => props.onRemoveAttachment(a.id)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <TriggerMenu triggers={triggers} onSelect={onSelect} onOpenChange={(open) => (menuOpen.current = open)}>
        <TriggerMenuInput
          ref={boxRef}
          data-view-focus
          rows={1}
          className="kd-composer-box"
          aria-label="Message Claude"
          placeholder="Message Claude…"
          value={value}
          disabled={disabled}
          onChange={(e) => {
            // Typing makes the recalled text the new draft.
            recall.forget();
            onChange(e.target.value);
          }}
          onKeyDown={onKey}
          onPaste={onPaste}
        />
        <div className="kd-sr-only">
          <TriggerMenuStatus />
        </div>
        <TriggerMenuContent className="kd-menu" anchor={anchor} side="top" align="start" sideOffset={4}>
          <TriggerMenuList aria-label="Slash commands">
            {(state) =>
              matchCommands(`/${state.query}`, commands).map((c) => (
                <TriggerMenuItem key={c.name} value={c.name} label={c.name} className="kd-menu-item">
                  <span className="kd-menu-name">/{c.name}</span>
                  {c.argumentHint && <span className="kd-menu-hint">{c.argumentHint}</span>}
                  {c.description && <span className="kd-menu-desc">{c.description}</span>}
                </TriggerMenuItem>
              ))
            }
          </TriggerMenuList>
        </TriggerMenuContent>
      </TriggerMenu>
      <div className="kd-composer-hint" data-shell={shell || undefined}>
        {shell
          ? "Shell mode · runs in the session folder; the output joins the conversation"
          : "/ commands · ! shell · ↑ earlier messages · paste images"}
      </div>
    </div>
  );
}
