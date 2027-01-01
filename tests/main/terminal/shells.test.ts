import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { shellEnv } from "../../../src/main/terminal/shell-env.js";
import { type ShellMsg, Shells } from "../../../src/main/terminal/shells.js";

const cwd = mkdtempSync(join(tmpdir(), "shells-"));

/** A real shell in a real terminal, and what it says. `reads`: the window draws what comes at once. */
function opened({
  shell = "/bin/bash",
  reads = true,
  args,
}: {
  shell?: string;
  reads?: boolean;
  args?: string[];
} = {}) {
  const said: ShellMsg[] = [];
  const shells: Shells = new Shells((msg) => {
    said.push(msg);
    if (reads && msg.type === "wrote") shells.read(msg.id, msg.text.length);
  });
  shells.start({ id: "a", shell, ...(args && { args }), cwd, size: { cols: 80, rows: 24 } });
  onTestFinished(() => shells.endAll());
  const text = () => said.flatMap((msg) => (msg.type === "wrote" ? [msg.text] : [])).join("");
  const doing = () => said.findLast((msg) => msg.type === "doing")?.command;
  const ended = () => said.find((msg) => msg.type === "ended");
  const started = () => said.find((msg) => msg.type === "started")?.pid;
  return { shells, text, doing, ended, started };
}

it("answers a program that asks for input, and says what runs", async () => {
  const { shells, text, doing, ended } = opened();
  shells.write("a", `read -p "Which one? " n; echo "It is $n in $PWD"\r`);
  // At the start of a line: the command itself has these words, and a ↵ typed before `read` runs doesn't end its line.
  // The first shell of a run took a CI machine 3 s once, probably since bash still had to be read from the disk. The
  // ones after it take a tenth of a second.
  await expect.poll(text, { timeout: 10_000 }).toMatch(/[\r\n]Which one\? $/);
  shells.write("a", "7\r");
  await expect.poll(text).toContain(`It is 7 in ${cwd}`);
  shells.write("a", "sleep 30\r");
  await expect.poll(doing).toBe("sleep 30");
  shells.write("a", "\x03");
  await expect.poll(doing).toBeNull();
  shells.write("a", "exit\r");
  await expect.poll(ended).toEqual({ type: "ended", id: "a", why: null });
}, 15_000);

it("says what runs in a pipeline whose first program is over, and that a command that wrote to its end is over", async () => {
  const { shells, doing } = opened();
  shells.write("a", "echo start | sleep 30\r");
  await expect.poll(doing).toBe("sleep 30");
  shells.write("a", "\x03");
  await expect.poll(doing).toBeNull();
  // It writes until it ends, so the last look begins while it still runs.
  shells.write("a", "timeout 1 yes | head -c 3000000 | tail -c 100000; sleep 0.3\r");
  await expect.poll(doing).toBe("sleep 0.3");
  await expect.poll(doing).toBeNull();
});

it("gives its size to what runs in it", async () => {
  const { shells, text } = opened();
  shells.resize("a", { cols: 91, rows: 17 });
  shells.write("a", "stty size\r");
  await expect.poll(text).toContain("17 91");
  // One that has just ended has no size to change, and takes no other with it.
  shells.write("a", "exit\r");
  for (let i = 0; i < 200; i++) {
    shells.resize("a", { cols: 80 + (i % 2), rows: 24 });
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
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

// dash, unlike bash, doesn't tell those in the background.
it.each(["/bin/bash", "/bin/sh"])(
  "ends what runs in %s with it, also in the background or held back",
  async (shell) => {
    const { shells, text, ended } = opened({ shell, reads: false });
    shells.write("a", "sleep 300 & echo pid=$! ; seq 1 400000\r");
    await expect.poll(() => text().length).toBeGreaterThan(200_000);
    const pid = Number(/pid=(\d+)/.exec(text())?.[1]);
    void shells.end("a");
    await expect.poll(ended, { timeout: 5_000 }).toEqual({ type: "ended", id: "a", why: null });
    // One that has ended can stay in the list for a while, as Z, until the system clears it.
    const state = () => spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim();
    await expect.poll(state).toMatch(/^(?:Z.*)?$/);
  },
);

it("says why a shell never worked", async () => {
  const { ended } = opened({ shell: "/bin/false" });
  await expect.poll(ended).toEqual({ type: "ended", id: "a", why: "/bin/false ended with exit code 1." });
});

it("runs another program than your shell, and says how that ended also once you typed in it", async () => {
  const { shells, text, ended } = opened({
    args: ["-c", `read -p "Host key? " n; echo "$n, $TERM, <$COLORTERM>"; exit 255`],
  });
  await expect.poll(text, { timeout: 10_000 }).toBe("Host key? ");
  shells.write("a", "yes\r");
  await expect.poll(ended).toEqual({ type: "ended", id: "a", why: "/bin/bash ended with exit code 255." });
  expect(text()).toContain("yes, xterm-256color, <>");
}, 15_000);

it("shows all that a program wrote before it ended, also when that is read late", async () => {
  const { shells, text, ended } = opened({ args: ["-c", "read n; seq 1 3000; echo The last line"] });
  shells.write("a", "\r");
  // The program writes and ends within this time, in which nothing of it is read.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  await expect.poll(ended).toEqual({ type: "ended", id: "a", why: null });
  expect(text()).toMatch(/\r\n2999\r\n3000\r\nThe last line\r\n$/);
});

it("shows all that a program wrote before it ended, also when the window can't keep up", async () => {
  // Just enough to be held back, so that the program can still write its last line and end.
  const args = ["-c", "head -c 200500 /dev/zero | tr '\\0' x; sleep 0.5; echo; echo The last line"];
  const { text, ended } = opened({ args, reads: false });
  await expect.poll(ended, { timeout: 10_000 }).toEqual({ type: "ended", id: "a", why: null });
  expect(text()).toMatch(/\r\nThe last line\r\n$/);
}, 15_000);

it("keeps MoonVane's own settings from the shell, and gives it a language on a Mac", () => {
  const env = { PATH: "/bin", ELECTRON_RUN_AS_NODE: "1", MOONVANE_PAGE_ORIGIN: "x" };
  expect(shellEnv(env, "linux")).toEqual({ PATH: "/bin", COLORTERM: "truecolor", TERM_PROGRAM: "MoonVane" });
  expect(shellEnv(env, "darwin")).toMatchObject({ LANG: "en_US.UTF-8" });
  // As `npm start` in tmux, and the AppImage, start it.
  const npm = {
    npm_lifecycle_event: "start",
    INIT_CWD: "/x",
    TMUX: "1",
    PATH: "/x/node_modules/.bin:/home/me/bin:/bin",
  };
  expect(shellEnv(npm, "linux")).toEqual({
    ...{ PATH: "/home/me/bin:/bin", COLORTERM: "truecolor", TERM_PROGRAM: "MoonVane" },
  });
  const image = { APPDIR: "/tmp/.mount_a", LD_LIBRARY_PATH: "/tmp/.mount_a/usr/lib:", PATH: "/tmp/.mount_a:/bin" };
  expect(shellEnv(image, "linux")).toEqual({ PATH: "/bin", COLORTERM: "truecolor", TERM_PROGRAM: "MoonVane" });
  expect(shellEnv({ LANG: "sv_SE.UTF-8" }, "darwin")).toMatchObject({ LANG: "sv_SE.UTF-8" });
});

it("says which process the shell is", async () => {
  const { shells, text, started } = opened();
  shells.write("a", 'echo "I am $$."\r');
  await expect.poll(text).toContain(`I am ${started()}.`);
});
