import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { type ShellMsg, Shells, shellEnv } from "../../../src/main/terminal/shells.js";

const cwd = mkdtempSync(join(tmpdir(), "shells-"));

/** A real shell in a real terminal, and what it says. `reads`: the window draws what comes at once. */
function opened({ shell = "/bin/bash", reads = true } = {}) {
  const said: ShellMsg[] = [];
  const shells: Shells = new Shells((msg) => {
    said.push(msg);
    if (reads && msg.type === "wrote") shells.read(msg.id, msg.text.length);
  });
  shells.start({ id: "a", shell, cwd, size: { cols: 80, rows: 24 } });
  onTestFinished(() => shells.end("a"));
  const text = () => said.flatMap((msg) => (msg.type === "wrote" ? [msg.text] : [])).join("");
  const doing = () => said.findLast((msg) => msg.type === "doing")?.command;
  const ended = () => said.find((msg) => msg.type === "ended");
  return { shells, text, doing, ended };
}

it("answers a program that asks for input, and says what runs", async () => {
  const { shells, text, doing, ended } = opened();
  shells.write("a", `read -p "Which one? " n; echo "It is $n in $PWD"\r`);
  await expect.poll(text).toContain("Which one? ");
  shells.write("a", "7\r");
  await expect.poll(text).toContain(`It is 7 in ${cwd}`);
  shells.write("a", "sleep 30\r");
  await expect.poll(doing).toBe("sleep 30");
  shells.write("a", "\x03");
  await expect.poll(doing).toBeNull();
  shells.write("a", "exit\r");
  await expect.poll(ended).toEqual({ type: "ended", id: "a", why: null });
});

it("gives its size to what runs in it", async () => {
  const { shells, text } = opened();
  shells.resize("a", { cols: 91, rows: 17 });
  shells.write("a", "stty size\r");
  await expect.poll(text).toContain("17 91");
});

it("waits for a window that can't keep up, and goes on once it has", async () => {
  const { shells, text } = opened({ reads: false });
  shells.write("a", "seq 1 400000\r");
  await expect.poll(() => text().length).toBeGreaterThan(200_000);
  // Nothing more comes of what would be 2.7 million characters.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const held = text().length;
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(text().length).toBe(held);
  expect(held).toBeLessThan(600_000);
  shells.read("a", held);
  await expect.poll(() => text().length).toBeGreaterThan(held);
});

it("ends what runs in it with it, also what was sent to the background or is held back", async () => {
  const { shells, text, ended } = opened({ reads: false });
  shells.write("a", "sleep 300 & echo pid=$! ; seq 1 400000\r");
  await expect.poll(() => text().length).toBeGreaterThan(200_000);
  const pid = Number(/pid=(\d+)/.exec(text())?.[1]);
  shells.end("a");
  await expect.poll(ended, { timeout: 5_000 }).toEqual({ type: "ended", id: "a", why: null });
  // One that has ended can stay in the list for a while, as Z, until the system clears it.
  const state = () => spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim();
  await expect.poll(state).toMatch(/^(?:Z.*)?$/);
});

it("says why a shell never worked", async () => {
  const { ended } = opened({ shell: "/bin/false" });
  await expect.poll(ended).toEqual({ type: "ended", id: "a", why: "/bin/false ended with exit code 1." });
});

it("keeps MoonVane's own settings from the shell, and gives it a language on a Mac", () => {
  const env = { PATH: "/bin", ELECTRON_RUN_AS_NODE: "1", MOONVANE_PAGE_ORIGIN: "x" };
  expect(shellEnv(env, "linux")).toEqual({ PATH: "/bin", COLORTERM: "truecolor", TERM_PROGRAM: "MoonVane" });
  expect(shellEnv(env, "darwin")).toMatchObject({ LANG: "en_US.UTF-8" });
  expect(shellEnv({ LANG: "sv_SE.UTF-8" }, "darwin")).toMatchObject({ LANG: "sv_SE.UTF-8" });
});
