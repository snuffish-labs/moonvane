// Which addresses are on this computer. The app pane opens only those.

/** Whether a host is this computer, as a URL writes it or bare (`::1`), as Chromium's certificate check does. By its name alone: one that merely resolves here doesn't count. */
export const isLocalHost = (hostname: string): boolean =>
  /^(?:(?:[a-z0-9-]+\.)*localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1)$/i.test(hostname);
