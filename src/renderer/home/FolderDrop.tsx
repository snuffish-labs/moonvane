import { type DragEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

export interface FolderDropProps {
  /** Off while an internal session drag (WS4) is active so pane splits and tab moves stay untouched. */
  disabled?: boolean;
  /** Called with the dropped folder when no inner target (Home, NoSessions, Composer image) handled the drop. */
  onDropFolder: (folder: File) => void;
  children: ReactNode;
}

/** True when a drag carries external OS files/folders rather than internal text/session drags or image-only drops. */
function isFolderCandidate(dt: DataTransfer | null): boolean {
  if (!dt) return false;
  const items = Array.from(dt.items ?? []);
  const fileItems = items.filter((item) => item.kind === "file");
  if (fileItems.length > 0 && fileItems.every((item) => item.type.startsWith("image/"))) return false;
  const types = Array.from(dt.types ?? []);
  return types.includes("Files") || (dt.files?.length ?? 0) > 0;
}

/** True when the drag is over a region that already shows its own folder drop affordance. */
function inOwnDropZone(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(".kd-home, .kd-sidebar-empty") !== null;
}

/**
 * Window-wide folder drop target (MM6c): lets a user drop a folder anywhere on the window to start a new session,
 * even when one or more sessions are already open, without interfering with Home, NoSessions, Composer images or WS4.
 */
export function FolderDrop({ disabled = false, onDropFolder, children }: FolderDropProps) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);

  const reset = useCallback(() => {
    depth.current = 0;
    setOver(false);
  }, []);

  useEffect(() => {
    if (disabled) reset();
  }, [disabled, reset]);

  useEffect(() => {
    if (!over) return;
    window.addEventListener("dragend", reset);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("dragend", reset);
      window.removeEventListener("blur", reset);
    };
  }, [over, reset]);

  const onDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (disabled || !isFolderCandidate(e.dataTransfer)) return;
    depth.current += 1;
    setOver(!inOwnDropZone(e.target));
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (disabled || !isFolderCandidate(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    setOver(!inOwnDropZone(e.target));
  };

  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    depth.current = Math.max(0, depth.current - 1);
    const leftWindow = e.relatedTarget === null || !(e.relatedTarget instanceof Node);
    if (depth.current === 0 || (leftWindow && !e.currentTarget.contains(e.relatedTarget as Node | null))) {
      depth.current = 0;
      setOver(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    reset();
    if (disabled || e.defaultPrevented) return;
    const dropped = e.dataTransfer?.files[0];
    if (!dropped || dropped.type.startsWith("image/")) return;
    e.preventDefault();
    onDropFolder(dropped);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping a folder is a pointer shortcut alongside ⌘N and Home.
    <div
      className="kd-folder-drop"
      data-folder-over={over || undefined}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {children}
      {over && (
        <div className="kd-folder-drop-overlay" role="status" aria-live="polite">
          <span className="kd-folder-drop-pill">Drop folder to start a new session</span>
        </div>
      )}
    </div>
  );
}
