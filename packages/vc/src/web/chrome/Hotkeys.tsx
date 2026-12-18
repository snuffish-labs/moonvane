import {
  HotkeysProvider,
  useAppHotkeyList,
  useCustomHotkeys,
  useFormatForDisplay,
  useHotkeyRecorder,
  type AppHotkey,
  type AppHotkeyId,
  type Hotkey,
  type PlatformHotkeys,
  type RecorderRejection,
} from "@tanstack/react-hotkeys";
import { useState, type ReactNode } from "react";
import { AppDialog } from "../ui/AppDialog";
import { PANE_KEYS } from "./pane-keys";
import { appHotkeys, keyLabel, loadCustom, saveCustom, type SessionShortcut, sessionShortcuts } from "./shortcuts";

export { appHotkeys, type SessionShortcut, sessionShortcuts };

/** Root provider: the app hotkeys plus the user's rebindings, kept in localStorage. */
export function AppHotkeysRoot({ children }: { children: ReactNode }) {
  // Read once: a new value would replace the custom hotkeys the user set since.
  const [saved] = useState(loadCustom);
  return (
    <HotkeysProvider appHotkeys={appHotkeys} customHotkeys={saved} onCustomHotkeysChange={saveCustom}>
      {children}
    </HotkeysProvider>
  );
}

/** A dialog's hotkey scope: while it is open, the page's hotkeys are suspended. */
export function OverlayScope({ scope, children }: { scope: string; children: ReactNode }) {
  return (
    <HotkeysProvider scope={scope} exclusive>
      {children}
    </HotkeysProvider>
  );
}

/** `keyLabel` with the provider's display options. */
export function useKeyLabel(): (hotkey: Hotkey | PlatformHotkeys<Hotkey>) => string {
  const format = useFormatForDisplay();
  return (hotkey) => keyLabel(hotkey, format);
}

/**
 * The hotkey's platform label, e.g. ⇧⌘E on macOS and Ctrl⇧E elsewhere. Every button with a shortcut
 * shows one: pass the app hotkey (so a rebinding shows) or the view's own key. Hidden from screen
 * readers, so the button's name stays its words.
 */
export function Kbd({ hotkey }: { hotkey: AppHotkey | Hotkey | PlatformHotkeys<Hotkey> | null | undefined }) {
  const format = useKeyLabel();
  const binding = typeof hotkey === "object" && hotkey !== null && "~appHotkey" in hotkey ? hotkey.hotkey : hotkey;
  const label = binding ? format(binding) : "";
  if (!label) return null;
  return (
    <kbd className="kbd" aria-hidden="true">
      {label}
    </kbd>
  );
}

const REJECTIONS: Record<RecorderRejection["reason"], string> = {
  "alt-graph": "AltGr combinations can't be used.",
  "missing-code": "That key can't be recorded.",
  whitespace: "Space and other blank keys can't be used alone.",
  validation: "That shortcut is already in use.",
  conflict: "That shortcut is already in use.",
};

/** The cheat sheet: every app shortcut with its status, and a recorder to rebind it. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return <ShortcutsBody onClose={onClose} />;
}

function ShortcutsBody({ onClose }: { onClose: () => void }) {
  const items = useAppHotkeyList();
  const { setCustomHotkey, resetCustomHotkey, resetCustomHotkeys, findConflicts } = useCustomHotkeys();
  const format = useFormatForDisplay();
  const [editing, setEditing] = useState<AppHotkeyId | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const recorder = useHotkeyRecorder({
    // Two steps allows sequences such as G G; Enter or a pause commits a single chord.
    maxSteps: 2,
    idleTimeoutMs: 1000,
    detectConflicts: { exclude: (r) => r.options.appHotkeyId === editing },
    validate: (hotkey, context) => {
      if (!editing) return false;
      const recordedWith = context.kind === "chord" ? { event: context.event } : { events: context.events };
      const clash = findConflicts(editing, hotkey, recordedWith);
      return clash.length === 0 || `Already used by “${clash[0]!.meta?.name ?? clash[0]!.id}”.`;
    },
    onReject: (rejection) => setProblem(rejection.message ?? REJECTIONS[rejection.reason]),
    onRecord: (hotkey, context) => {
      if (editing) {
        const recordedWith = context.kind === "chord" ? { event: context.event } : { events: context.events };
        setCustomHotkey(editing, hotkey, recordedWith);
      }
      setEditing(null);
      setProblem(null);
    },
    onCancel: () => {
      setEditing(null);
      setProblem(null);
    },
    onClear: () => {
      if (editing) setCustomHotkey(editing, null);
      setEditing(null);
      setProblem(null);
    },
  });

  const record = (id: AppHotkeyId) => {
    setProblem(null);
    setEditing(id);
    recorder.startRecording();
  };

  const groups = new Map<string, typeof items>();
  for (const item of items) {
    const group = item.appHotkey.meta?.group ?? "Other";
    groups.set(group, [...(groups.get(group) ?? []), item]);
  }

  return (
    // Escape cancels a recording, so the dialog is not dismissible while one is running.
    <AppDialog scope="shortcuts" label="Keyboard shortcuts" className="shortcuts" open onOpenChange={(open) => !open && onClose()} dismissible={!recorder.isRecording}>
        <h4>Keyboard shortcuts</h4>
        {[...groups].map(([group, rows]) => (
          <section key={group}>
            <h5>{group}</h5>
            <table>
              <tbody>
                {rows.map(({ appHotkey, status, isCustom }) => {
                  const recording = recorder.isRecording && editing === appHotkey.id;
                  const name = appHotkey.meta?.name ?? appHotkey.id;
                  return (
                    <tr key={appHotkey.id} data-status={status}>
                      <td className="shortcut-name">{name}</td>
                      <td className="shortcut-keys">
                        <button
                          className={recording ? "btn-key recording" : "btn-key"}
                          aria-label={`Change shortcut for ${name}`}
                          onClick={() => record(appHotkey.id)}
                        >
                          {recording
                            ? recorder.steps.length
                              ? `${recorder.steps.map((s) => format(s)).join(" ")} …`
                              : "Press keys…"
                            : appHotkey.hotkey
                              ? format(appHotkey.hotkey)
                              : "Unassigned"}
                        </button>
                        {isCustom && !recording && (
                          <button className="btn-link" onClick={() => resetCustomHotkey(appHotkey.id)}>
                            Reset
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ))}
        <section>
          <h5>Pane</h5>
          <table>
            <tbody>
              {PANE_KEYS.map(({ key, name }) => (
                <tr key={name}>
                  <td className="shortcut-name">{name}</td>
                  <td className="shortcut-keys">
                    <span className="btn-key fixed" title="A key of the pane itself; it cannot be changed">
                      {format(key)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <p className="shortcuts-help" role="status">
          {problem ?? (recorder.isRecording ? "Press the new shortcut. Enter saves, Esc cancels, Backspace unassigns." : "Click a shortcut to change it.")}
        </p>
        <div className="row">
          <button className="btn-ghost" onClick={resetCustomHotkeys} disabled={recorder.isRecording}>
            Reset all
          </button>
          <button className="btn-blue" onClick={onClose} disabled={recorder.isRecording}>
            Done
            <Kbd hotkey="Escape" />
          </button>
        </div>
    </AppDialog>
  );
}
