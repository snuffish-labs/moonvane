import { expect, it } from "vitest";
import { remoteControl, serviceOf } from "../../src/server/remote-control.js";

const env = { LISTEN_PID: "7", LISTEN_FDS: "1", STATE_DIRECTORY: "/var/lib/moonvane" };

it("listens only on the one socket that systemd opened for it", () => {
  expect(serviceOf(env, 7)).toEqual({ fd: 3, folder: "/var/lib/moonvane" });
  expect(() => serviceOf({}, 7)).toThrow("systemd starts this");
  // Another process's, such as the shell's that a session's command ran in.
  expect(() => serviceOf(env, 8)).toThrow("systemd starts this");
  expect(() => serviceOf({ ...env, STATE_DIRECTORY: undefined }, 7)).toThrow("StateDirectory");
});

it("says how to use it for a word that isn't there", async () => {
  await expect(remoteControl(["sreve"])).rejects.toThrow("Usage: moonvane --remote-control serve");
});
