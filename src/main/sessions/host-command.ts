// How MoonVane starts its session host: itself once more, without a window (decision 2706).

const SWITCH = "--session-host=";

/** What makes MoonVane a host that listens at `socket`. `app` is this repository, or null in a packaged app. */
export function hostArgs(socket: string, app: string | null, platform = process.platform): string[] {
  return [
    ...(app === null ? [] : [app]),
    `${SWITCH}${socket}`,
    // It never shows a page, so it needs neither a display nor Chromium's own processes, nor a sandbox for them.
    ...(platform === "linux" ? ["--ozone-platform=headless"] : []),
    ...["--disable-gpu", "--in-process-gpu", "--no-zygote", "--no-sandbox"],
    "--enable-features=NetworkServiceInProcess2",
    // V8 gives new objects up to 16 MB before it clears them, and keeps that memory. With 2 MB it clears more often: about
    // a tenth more CPU in a long turn, and 20 MB less held after it.
    "--js-flags=--max-semi-space-size=2",
    // What Chromium misses without a desktop is no news; what the sessions write still comes.
    "--log-level=3",
  ];
}

/** Where to listen, when this process is to be the session host; null when it is MoonVane. */
export function hostSocketOf(argv: readonly string[]): string | null {
  return argv.find((arg) => arg.startsWith(SWITCH))?.slice(SWITCH.length) ?? null;
}
