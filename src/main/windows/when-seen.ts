/** What of a window says whether it can be seen. */
export interface SeenWindow {
  isVisible(): boolean;
  isMinimized(): boolean;
  on(event: "show" | "restore", listener: () => void): unknown;
  removeListener(event: "show" | "restore", listener: () => void): unknown;
}

/**
 * Settles once `win` can be seen: at once while it is, else when it is shown or restored. The page can't tell by itself,
 * since it runs at full speed while the window is hidden (`backgroundThrottling` in `main-windows.ts`).
 */
export function whenSeen(win: SeenWindow | null): Promise<void> {
  if (!win || (win.isVisible() && !win.isMinimized())) return Promise.resolve();
  return new Promise((resolve) => {
    const seen = () => {
      win.removeListener("show", seen);
      win.removeListener("restore", seen);
      resolve();
    };
    win.on("show", seen);
    win.on("restore", seen);
  });
}
