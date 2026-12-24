// Settings › Phone's IPC (decision 1651): only the Settings window sees a code, asks for one or removes a phone.

import type { PhoneLink } from "./phone-link.js";

const DOWNLOAD = "https://tailscale.com/download";

export function servePhone<E>(deps: {
  ipcMain: { handle(channel: string, listener: (e: E, ...args: unknown[]) => unknown): void };
  fromSettings: (e: E) => boolean;
  link: Pick<PhoneLink, "state" | "look" | "offer" | "withdraw" | "remove">;
  openExternal: (url: string) => Promise<void>;
}): void {
  const { ipcMain, fromSettings, link, openExternal } = deps;
  const handle = (channel: string, fn: (arg: unknown) => unknown) =>
    ipcMain.handle(channel, (e, arg) => {
      if (!fromSettings(e)) throw new Error(`${channel} is only for the Settings window`);
      return fn(arg);
    });

  handle("phone:get", () => link.state());
  handle("phone:look", () => link.look());
  handle("phone:offer", () => link.offer());
  handle("phone:withdraw", () => link.withdraw());
  handle("phone:remove", (id) => {
    if (typeof id !== "string") throw new Error("phone:remove needs a phone's id");
    return link.remove(id);
  });
  handle("phone:open-tailscale", () => {
    const { address } = link.state();
    return openExternal(address.state === "consent" ? address.url : DOWNLOAD);
  });
}
