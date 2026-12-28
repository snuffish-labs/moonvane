// Settings › Accounts' GitHub (plan GH2): only MoonVane's page asks, and it never sees the token.

import type { GitHub } from "@moonvane/github";
import type { MainSettings } from "../settings/main-settings.js";

export function serveGitHub<E>(deps: {
  ipcMain: { handle(channel: string, listener: (e: E, ...args: unknown[]) => unknown): void };
  fromSettings: (e: E) => boolean;
  gitHub: Pick<GitHub, "state" | "account" | "repositories">;
  settings: Pick<MainSettings, "set" | "current">;
}): void {
  const { ipcMain, fromSettings, gitHub, settings } = deps;
  const handle = (channel: string, fn: () => unknown) =>
    ipcMain.handle(channel, (e) => {
      if (!fromSettings(e)) throw new Error(`${channel} is only for MoonVane's page`);
      return fn();
    });

  handle("github:get", () => gitHub.state());
  handle("github:use", async () => {
    // Saved only once GitHub takes the sign-in, so what is wrong shows where you pressed.
    const was = settings.current.gitHub;
    await gitHub.account();
    // You stopped it while GitHub was slow to answer, and the last thing you said counts.
    if (was && !settings.current.gitHub) return;
    await settings.set("gitHub", "on");
  });
  handle("github:repositories", () => gitHub.repositories());
}
