// What the full-screen view shows, by what is known of the server and what is chosen in it.
import { expect, it } from "vitest";
import { screen } from "../../src/server/view/screen.js";
import { painted, plain, widthOf, wrap } from "../../src/server/view/text.js";
import { DATA, modelOf, sessionOf, statusOf } from "./view-example.js";

const linesOf = (...of: Parameters<typeof modelOf>) =>
  screen(modelOf(...of)).map((line) =>
    line
      .map(({ text }) => text)
      .join("")
      .trimEnd(),
  );
const shown = (...of: Parameters<typeof modelOf>) => linesOf(...of).join("\n");
const approval = (lines: string[]) => ({
  open: { id: "1", latest: null, waits: { kind: "approval" as const, id: "a", tool: "Bash", lines } },
});

it("shows the menu, the sessions with yours first, and what the first one asks", () => {
  expect(shown()).toBe(
    [
      " MoonVane on north                                                             ✓ running for 6 days",
      "",
      " Claude plan 41% of 5 hours    Memory 3.1 of 8 GB    Disk 412 GB free",
      "",
      " › Sessions        1 needs you     │  ● Fix the cart total              acme/shop-web    12 min",
      "   Devices         2 connected     │  ◆ Add order export                acme/api         now",
      "   Accounts        Claude          │  ✓ Upgrade to Node 26              acme/shop-web    08:40",
      "   Repositories    2               │",
      `   Settings        3 at a time     │ ${"─".repeat(63)}`,
      "   Logs            nothing wrong   │  Fix the cart total   1 commit isn't pushed",
      "   Check           all work        │",
      "   Update          ready           │  Found it: the discount is taken off twice when a cart is",
      "   Stop or remove                  │  reloaded. Added a test for it.",
      "                                   │",
      "                                   │  Asks: Should old carts be put right too?",
      "                                   │",
      "                                   │   1  Old carts too   suggested",
      "                                   │   2  Only new carts",
      "                                   │   3  Write an answer",
      "                                   │",
      "                                   │",
      "                                   │",
      "",
      " j k choose   ↵ go in   1 2 3 answer   p pause all   : command   q leave",
    ].join("\n"),
  );
});

it("shows each limit and phone alert with what there is on either side of it", () => {
  const text = shown({ item: "Settings", inside: true });
  expect(text).toContain("│  Limits\n");
  expect(text).toContain("│   Sessions at the same time         ‹  3        ›\n");
  expect(text).toContain("│   Go on without you for             ‹  8 hours  ›\n");
  expect(text).toContain("│   Start nothing new at              ‹  80%      ›\n");
  expect(text).toContain("│  Alerts on your phone\n");
  expect(text).toContain("│   A session needs you               ‹  on       ›\n");
  expect(text).toContain("│   The server needs you              ‹  on       ›\n");
  expect(text).toContain(" j k choose   h l change   esc back to the menu   : command   q leave");
  expect(text).toContain("│  Updates\n");
  expect(text).toContain("│   MoonVane and Claude Code          ‹  ask me   ›\n");
  expect(text).toContain("│   Repositories                      /var/lib/moonvane/repos\n");
  expect(shown({ item: "Settings", inside: true, row: 3 })).toContain("h l change");
  expect(shown({ item: "Settings", inside: true, row: 5 })).not.toContain("h l change");
  expect(shown({ item: "Settings", inside: true, row: 6 }, {}, 48, 20)).toContain("\n /var/lib/moonvane/repos\n");
  expect(shown({ item: "Settings", inside: true }, {}, 48, 20)).toMatch(/Go on without you for +‹ {2}8 hours {2}›/);
});

it("says why a session that was started does nothing yet", () => {
  const held = sessionOf({ state: "idle", held: "others" });
  const text = shown({}, { status: statusOf({ sessions: [held] }), open: null });
  expect(text).toMatch(/○ Fix the cart total +acme\/shop-web +waits/);
  expect(text).toContain("Waits until another is idle.");
});

it("says how to start the first session", () => {
  const status = DATA.status && { ...DATA.status, sessions: [] };
  expect(shown({}, { status, open: null })).toContain("No sessions. n starts one.");
});

it("has the menu and an open session each as the whole of a narrow terminal", () => {
  const menu = linesOf({}, {}, 48, 20);
  expect(menu[0]).toBe(" north                                ✓ running");
  expect(menu).toContain(" ● Fix the cart total                12 min");
  expect(menu.at(-1)).toBe(" jk choose   ↵ open   : command   q leave");
  const session = linesOf({ inside: true }, {}, 48, 20);
  expect(session.slice(0, 4)).toEqual([
    ` ‹ Fix the cart total${" ".repeat(25)}●`,
    "",
    " acme/shop-web",
    " 1 commit isn't pushed",
  ]);
  expect(session).toContain("  3  Write an answer");
  expect(session.join("\n")).not.toContain("Accounts");
});

it("fills a terminal of any size exactly", () => {
  const states = [{}, { inside: true }, { command: { before: "st", after: "", pick: 0 } }, { item: "Check" as const }];
  for (const [columns, rows] of [
    [100, 24],
    [79, 20],
    [200, 60],
    [30, 8],
    [81, 5],
  ])
    for (const state of states) {
      const lines = screen(modelOf(state, {}, columns, rows));
      expect(lines).toHaveLength(rows ?? 0);
      const widths = lines.map((line) => line.reduce((sum, { text }) => sum + widthOf(text), 0));
      expect(new Set(widths)).toEqual(new Set([columns]));
    }
});

it("says how much of an approval doesn't fit, and reads it whole", () => {
  const data = approval(Array.from({ length: 30 }, (_, i) => `step ${i}`));
  const cut = shown({}, data);
  expect(cut).toContain("Asks: May it use Bash?");
  expect(cut).toMatch(/step 0\n[\s\S]*… 2\d more lines\. v reads it all/);
  expect(cut).toContain("3  Deny and say why");
  const [first, last] = [shown({ reading: 0 }, data), shown({ reading: 999 }, data)];
  expect(first).toContain("step 0");
  expect(first).not.toContain("more lines");
  expect(last).toContain("step 29");
});

it("asks a card's questions one after another, and marks more than one answer", () => {
  const options = ["Chrome", "Safari"].map((label) => ({ label, description: "" }));
  const question = (text: string, multiSelect: boolean) => ({ question: text, header: "", multiSelect, options });
  const questions = [question("Which first?", false), question("Which more?", true)];
  const open = { id: "1", latest: null, waits: { kind: "question" as const, id: "q", questions } };
  expect(shown({}, { open })).toContain("Asks: Which first?");
  const given = { asked: "q", answers: { "Which first?": "Chrome" }, marked: ["Safari"] };
  const second = shown({ given }, { open });
  expect(second).toContain("Asks: Which more?");
  expect(second).toContain("1  ○ Chrome");
  expect(second).toContain("2  ✓ Safari");
  expect(second).toContain("4  Answer with the 1 marked");
  // Another card's answers aren't this one's.
  expect(shown({ given: { ...given, asked: "older" } }, { open })).toContain("Asks: Which first?");
});

it("says when only MoonVane can answer", () => {
  const choices = Array.from({ length: 10 }, (_, i) => ({ id: `${i}`, title: `Choice ${i}` }));
  const pick = { kind: "pick" as const, id: "s", title: "Which look?", choices, recommended: null };
  for (const waits of [pick, { kind: "elsewhere" as const, id: "e" }])
    expect(shown({}, { open: { id: "1", latest: null, waits } })).toContain("You answer this one in MoonVane.");
  const few = { ...pick, choices: choices.slice(0, 2), recommended: "1" };
  expect(shown({}, { open: { id: "1", latest: null, waits: few } })).toContain("2  Choice 1   suggested");
});

it("shows why a session ended, and why the server doesn't answer", () => {
  const ended = sessionOf({ state: "ended", why: "The folder is gone." });
  const status = statusOf({ paused: true, sessions: [ended] });
  const text = shown({}, { status, open: null });
  expect(text).toContain("✕ Fix the cart total");
  expect(text).toContain("The folder is gone.");
  expect(text).toContain("‖ paused");
  expect(text).toContain("p go on");
  const down = shown({}, { status: null, look: null, open: null, down: "MoonVane doesn't run on this server." });
  expect(down).toContain("✕ doesn't run");
  expect(down).toContain("MoonVane doesn't run on this server.");
  expect(down).not.toContain("nothing wrong");
});

it("shows what broke a turn, and a question in the chat once", () => {
  const latest = {
    words: [
      { from: "claude" as const, text: "I moved the export." },
      { from: "claude" as const, text: "Merge it now?" },
    ],
    failed: "The API didn't answer.",
  };
  const waits = { kind: "chat" as const, id: "chat-1", question: "Merge it now?", answers: ["Yes"] };
  const text = shown({}, { open: { id: "1", latest, waits } });
  expect(text).toContain("I moved the export.");
  expect(text).toContain("The API didn't answer.");
  expect(text.split("Merge it now?")).toHaveLength(2);
});

it("keeps the chosen session in sight among many", () => {
  const sessions = Array.from({ length: 30 }, (_, i) => sessionOf({ id: `${i}`, name: `Task ${i}`, state: "idle" }));
  const text = shown({ inside: true, session: "20" }, { status: statusOf({ sessions }), open: null });
  expect(text).toContain("○ Task 20");
  expect(text).toContain("24 more");
});

it("groups Accounts into AI providers and Code hosts, shows provider tags when mixed, and hides Claude plan when Claude is out", () => {
  const parts = [
    ...(DATA.parts ?? []).slice(0, 3),
    {
      name: "Antigravity",
      state: "right" as const,
      says: "Signed in as sam@gmail.com (agy 0.14)",
      word: "sign-in antigravity",
    },
    ...(DATA.parts ?? []).slice(3),
  ];
  const accounts = shown({ item: "Accounts", inside: true }, { parts });
  expect(accounts).toMatch(/Accounts +Claude, agy/);
  expect(accounts).toContain("│  AI providers\n");
  expect(accounts).toMatch(/│ {3}Default provider +‹ {2}Claude {3}›\n/);
  expect(accounts).toMatch(/│ {2}✓ Claude +Signed in as sam@example\.com\n/);
  expect(accounts).toMatch(/│ {2}✓ Antigravity +Signed in as sam@gmail\.com \(agy 0\.14\)\n/);
  expect(accounts).toContain("│  Code hosts\n");
  expect(accounts).toMatch(/│ {2}✓ GitHub +Signed in as sam\n/);
  expect(accounts).toContain("h l change");

  // Antigravity-only server hides Claude's 5-hour plan meter and shows Antigravity in the menu.
  const agyOnly = parts.map((part) => (part.name === "Claude" ? { ...part, state: "out" as const } : part));
  const agyScreen = shown(
    { item: "Accounts", inside: true },
    { parts: agyOnly, status: statusOf({ defaultProvider: "antigravity" }) },
  );
  expect(agyScreen).toMatch(/Accounts +Antigravity/);
  expect(agyScreen).toContain("‹  Antigravity  ›");
  expect(agyScreen).not.toContain("Claude plan");

  // When default provider drops out while the other stays signed in, the menu warns on the default.
  expect(shown({}, { parts: agyOnly })).toMatch(/Accounts +Claude out/);

  // Non-default sessions carry a subtle provider tag only when 2+ providers are running.
  const mixed = statusOf({
    defaultProvider: "claude",
    sessions: [
      sessionOf({ id: "1", name: "Fix the cart total", provider: "claude" }),
      sessionOf({
        id: "2",
        name: "Add order export",
        repository: "acme/api",
        state: "working",
        provider: "antigravity",
      }),
    ],
  });
  const mixedScreen = shown({}, { status: mixed });
  expect(mixedScreen).toMatch(/◆ Add order export {2}agy +acme\/api/);
  expect(mixedScreen).not.toMatch(/Fix the cart total +claude/);
});

it("shows the rows of the other items", () => {
  const { parts } = DATA;
  const out = parts?.map((part) => (part.name === "Claude" ? { ...part, state: "wrong" as const } : part)) ?? null;
  expect(shown({ item: "Accounts" }, { parts: out })).toMatch(/Accounts +signed out/);
  expect(shown({ item: "Accounts" }, { parts: out })).toContain("az isn't installed");
  expect(shown({ item: "Accounts" }, { parts: out })).not.toContain("systemd");
  expect(shown({ item: "Check" }, { parts: out })).toMatch(/Check +1 to mend/);
  expect(shown({ item: "Repositories" })).toContain("acme/api");
  const trusted = { status: statusOf({ trusted: ["acme/shop-web"] }) };
  const at = (row: number) => shown({ item: "Repositories", inside: true, row }, trusted);
  expect(at(1)).toMatch(/acme\/shop-web +Its settings load without asking/);
  expect(at(1)).toContain("↵ start a session   f forget trust");
  expect(at(0)).not.toContain("forget trust");
  expect(shown({ item: "Update" })).toContain("Get 0.10.0");
  expect(shown({ item: "Update" }, { versions: { mine: "1.0.0", newest: "1.0.0" } })).toContain("1.0.0 is the newest.");
  expect(shown({ item: "Logs" }, { logs: ["one", "two"], restarts: 2 })).toMatch(/two[\s\S]*restarted 2×/);
});

it("says which devices are connected, and why a phone can't be", () => {
  const text = shown({ item: "Devices" });
  expect(text).toContain("✓ MoonVane            Connected from your computer");
  expect(text).toMatch(/✓ Sam's iPhone +Connected, paired 3 days ago/);
  expect(text).toMatch(/– Old iPhone +Here 9 days ago, paired 40 days ago/);
  expect(text).toContain("    Pair an iPhone");
  expect(text).not.toContain("can't reach");
  expect(shown({ item: "Devices", inside: true, row: 1 })).toContain("↵ take it off");
  const { devices } = DATA;
  if (!devices) throw new Error("The example has no devices");
  const away = { ...devices, app: false, way: { why: "Tailscale isn't running on this server." } };
  const old = { ...away, phones: devices.phones.slice(1) };
  expect(shown({ item: "Devices" }, { devices: old })).toMatch(/Devices +none connected/);
  expect(shown({ item: "Devices" }, { devices: old })).toContain("can't reach it now. Tailscale isn't running");
  // With no phone there is nothing that can't come.
  expect(shown({ item: "Devices" }, { devices: { ...away, phones: [] } })).not.toContain("can't reach");
});

it("says the chosen row's words whole where the row cuts them, and what ↵ does there", () => {
  const why = "Can't tell. The tool gave no answer in ten seconds, so it may be waiting for something.";
  const parts = [{ name: "Claude", state: "wrong" as const, says: why, word: "sign-in claude" }];
  const text = shown({ item: "Check", inside: true }, { parts }, 48, 20);
  expect(text).toContain("so it may be waiting for");
  expect(text).toContain("↵ do it");
  const [{ word: _, ...nothing } = { name: "", state: "right" as const, says: "" }] = parts;
  expect(shown({ item: "Check", inside: true }, { parts: [nothing] })).not.toContain("↵ do it");
});

it("suggests words on the command line, and scrolls to the chosen one", () => {
  const text = shown({ command: { before: "st", after: "", pick: 0 } });
  expect(text).toContain("› start <repository> <task>");
  expect(text).toContain("  stop <session>");
  expect(text).toContain("moonvane --remote-control start <repository> <task>");
  expect(shown({ command: { before: "", after: "", pick: 8 } })).toMatch(/› \S/);
  expect(shown({ command: { before: "stop 3", after: "", pick: 0 } })).toContain("moonvane --remote-control stop 3");
});

it("takes out what Claude wrote that a terminal would obey", () => {
  const latest = { words: [{ from: "claude" as const, text: "a\x1b[2Jb\x07c\u009b31m" }] };
  const out = painted(screen(modelOf({}, { open: { id: "1", latest, waits: null } })), 24);
  expect(out).toContain("a[2Jbc31m");
  expect(plain("a\tb")).toBe("a  b");
  // Those that turn text around or hide in it would show a command as another one.
  expect(plain("rm \u202Etxt\u200Bx")).toBe("rm \\u{202E}txt\\u{200B}x");
  expect(plain("👩‍💻")).toBe("👩‍💻");
  // biome-ignore lint/suspicious/noControlCharactersInRegex: only colours and the first move may be left.
  expect(out.replace(/\x1b\[[\d;]*m/g, "").replace("\x1b[H", "")).not.toMatch(/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f]/);
});

it("wraps by how wide letters are in a terminal", () => {
  expect(wrap("日本語 text", 6)).toEqual(["日本語", "text"]);
  expect(wrap("abcdefgh ij", 4)).toEqual(["abcd", "efgh", "ij"]);
  expect(wrap("+   if (a) {\n    return b  // c", 20)).toEqual(["+   if (a) {", "    return b  // c"]);
  expect(wrap("    abcdef", 6)).toEqual(["    ", "abcdef"]);
});

it("turns a bar around in a terminal of few colours, and gives it no other", () => {
  const line = [
    { text: "a", colour: "soft" as const, on: "bar" as const },
    { text: "b", colour: "soft" as const },
  ];
  expect(painted([line], 4)).toBe("\x1b[H\x1b[0;7ma\x1b[0;90mb\x1b[0m");
});
