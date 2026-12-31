// How MoonVane starts its session host: itself once more, without a window (decision NNNN).

const SWITCH = "--session-host=";

/** What to run for a host that listens at `socket`. `app` is this repository, or null in a packaged app. */
export function hostCommand(
  socket: string,
  app: string | null,
  { platform, execPath, env }: Pick<NodeJS.Process, "platform" | "execPath" | "env"> = process,
): { file: string; args: string[] } {
  return {
    // An AppImage's own files are gone once it is: the host gets a mount of its own.
    file: env.APPIMAGE ?? execPath,
    args: [
      ...(app === null ? [] : [app]),
      `${SWITCH}${socket}`,
      // It never shows a page, so it needs neither a display nor Chromium's own processes, nor a sandbox for them.
      ...(platform === "linux" ? ["--ozone-platform=headless"] : []),
      ...["--disable-gpu", "--in-process-gpu", "--no-zygote", "--no-sandbox"],
      "--enable-features=NetworkServiceInProcess2",
      // What Chromium misses without a desktop is no news; what the sessions write still comes.
      "--log-level=3",
    ],
  };
}

/** Where to listen, when this process is to be the session host; null when it is MoonVane. */
export function hostSocketOf(argv: readonly string[]): string | null {
  return argv.find((arg) => arg.startsWith(SWITCH))?.slice(SWITCH.length) ?? null;
}
