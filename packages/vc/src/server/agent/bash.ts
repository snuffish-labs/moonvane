import { spawn } from "node:child_process";
import { basename, isAbsolute, join } from "node:path";
import { type BashResult, CAPS } from "../../shared/protocol.js";

/** Same limit as Claude Code's `!` mode gives a command before it stops it. */
export const BASH_TIMEOUT_MS = 120_000;

export type ShellFn = (command: string, cwd: string, signal: AbortSignal) => Promise<BashResult>;

/** Keeps the end of long output: that is where errors and summaries are. */
export function capOutput(s: string, max: number = CAPS.message): string {
  return s.length > max ? "…" + s.slice(s.length - max) : s;
}

/** How long a stopped command gets after SIGTERM before its process group gets SIGKILL. */
export const BASH_KILL_GRACE_MS = 3_000;
/** How long output may still arrive after the shell exits; a background child holding the pipes is cut off then. */
export const BASH_DRAIN_MS = 200;

/**
 * Runs `command` with the user's shell in `cwd`, stdout and stderr interleaved as they arrive.
 * Stops it after `timeoutMs` (BASH_TIMEOUT_MS) or when `signal` aborts.
 *
 * The shell leads its own process group, so a stop reaches every process it started (`cmd &`,
 * `npm run dev`): SIGTERM first, SIGKILL after `graceMs` (BASH_KILL_GRACE_MS). The result comes when the shell
 * exits plus BASH_DRAIN_MS, not on `close`: a background child that keeps the pipes open would hold
 * `close` back for as long as it runs, and the session would stay busy.
 */
export const runShell = (
  command: string,
  cwd: string,
  signal: AbortSignal,
  { timeoutMs = BASH_TIMEOUT_MS, graceMs = BASH_KILL_GRACE_MS } = {},
): Promise<BashResult> =>
  new Promise((resolve) => {
    const shell = process.env.SHELL || "/bin/sh";
    const child = spawn(shell, ["-c", command], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
      detached: true,
    });
    let out = "";
    let timedOut = false;
    let finished = false;
    let exited = false;
    let escalate: NodeJS.Timeout | undefined;
    let drain: NodeJS.Timeout | undefined;
    const add = (b: Buffer) => {
      out = capOutput(out + b.toString("utf8"), CAPS.message * 2);
    };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    const signalGroup = (sig: NodeJS.Signals) => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, sig);
      } catch (e) {
        // ESRCH: the group is gone, every process in it has exited. Anything else: no group to signal, so the shell alone.
        if ((e as NodeJS.ErrnoException).code !== "ESRCH") child.kill(sig);
      }
    };
    const kill = () => {
      if (finished || escalate) return;
      signalGroup("SIGTERM");
      escalate = setTimeout(() => signalGroup("SIGKILL"), graceMs);
      escalate.unref();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    const done = (exitCode: number | null, extra = "") => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(drain);
      signal.removeEventListener("abort", kill);
      // A stop goes on to SIGKILL in the background if the group outlives SIGTERM; a plain finish leaves
      // any background child alone, as a terminal would. Either way vc stops reading its pipes.
      child.stdout.destroy();
      child.stderr.destroy();
      resolve({ command, output: capOutput(out + extra), exitCode, timedOut });
    };
    if (signal.aborted) kill();
    else signal.addEventListener("abort", kill, { once: true });
    child.on("error", (e) => {
      // A failed spawn has no exit; a failed kill after exit is not an error of the command.
      if (!exited) done(null, `${out ? "\n" : ""}${e.message}`);
    });
    child.on("exit", (code) => {
      exited = true;
      drain = setTimeout(() => done(code), BASH_DRAIN_MS);
    });
    child.on("close", (code) => done(code));
  });

const escapeTags = (s: string) => s.replace(/<\/(bash-input|bash-stdout|bash-stderr)>/g, "<\\/$1>");

/** The text Claude sees: Claude Code's own `!` mode wrappers, so the model reads it the same way. */
export function bashContext(r: BashResult): string {
  const status = r.timedOut ? "\n(stopped after 2 minutes)" : r.exitCode ? `\n(exit code ${r.exitCode})` : "";
  return `<bash-input>${escapeTags(r.command)}</bash-input>\n<bash-stdout>${escapeTags(r.output)}${status}</bash-stdout><bash-stderr></bash-stderr>`;
}

// ---- Files a Bash command plainly writes (the mixed-pick gate's view of a Bash call) ----

/** A shell word: its text with quotes removed, and whether an expansion (`$x`, `$(…)`, backticks) makes it unknown. */
type Word = { text: string; dynamic: boolean };
type Tok = Word | { op: string };
const isOp = (t: Tok): t is { op: string } => "op" in t;

/** Longest first, so `>>` is read before `>`. */
const OPS = [
  "&>>",
  "<<-",
  "<<<",
  "&&",
  "||",
  ";;",
  "|&",
  ">>",
  ">|",
  ">&",
  "&>",
  "<<",
  "<&",
  "<>",
  ";",
  "&",
  "|",
  "(",
  ")",
  "<",
  ">",
];
const WRITE_REDIRECTS: ReadonlySet<string> = new Set([">", ">>", ">|", ">&", "&>", "&>>", "<>"]);
const READ_REDIRECTS: ReadonlySet<string> = new Set(["<", "<<", "<<-", "<<<", "<&"]);
/** Words that run the command after them (`sudo -E cmd`); their own options are skipped. */
const WRAPPERS: ReadonlySet<string> = new Set(["command", "builtin", "exec", "nohup", "time", "sudo", "doas", "env"]);
const NONE: ReadonlySet<string> = new Set();

function skipBracketed(s: string, start: number, open: "(" | "{"): number {
  const close = open === "(" ? ")" : "}";
  let depth = 0;
  for (let j = start; j < s.length; j++) {
    if (s[j] === open) depth++;
    else if (s[j] === close && --depth === 0) return j + 1;
  }
  return s.length;
}

/** The index just past the `$name`, `${…}`, `$(…)` or backtick span at `i`. */
function skipExpansion(s: string, i: number): number {
  if (s[i] === "`") {
    const end = s.indexOf("`", i + 1);
    return end < 0 ? s.length : end + 1;
  }
  const open = s[i + 1];
  if (open === "(" || open === "{") return skipBracketed(s, i + 1, open);
  const m = /^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9?@#$!*-])?/.exec(s.slice(i + 1));
  return i + 1 + (m?.[0].length ?? 0);
}

type Heredoc = { delim: string; strip: boolean };

function skipOneHeredoc(src: string, start: number, h: Heredoc): number {
  let i = start;
  while (i < src.length) {
    const end = src.indexOf("\n", i);
    const line = src.slice(i, end < 0 ? src.length : end);
    i = end < 0 ? src.length : end + 1;
    const normalized = h.strip ? line.replace(/^\t+/, "") : line;
    if (normalized === h.delim) break;
  }
  return i;
}

function skipHeredocs(src: string, start: number, heredocs: Heredoc[]): number {
  let i = start;
  for (const h of heredocs) i = skipOneHeredoc(src, i, h);
  return i;
}

function readDoubleQuotedStep(src: string, i: number): { text: string; dynamic: boolean; next: number } {
  const ch = src[i] ?? "";
  if (ch === "\\" && i + 1 < src.length) return { text: src[i + 1] ?? "", dynamic: false, next: i + 2 };
  if (ch === "$" || ch === "`") {
    const j = skipExpansion(src, i);
    return { text: src.slice(i, j), dynamic: true, next: j };
  }
  return { text: ch, dynamic: false, next: i + 1 };
}

function readDoubleQuoted(src: string, start: number): { text: string; dynamic: boolean; next: number } {
  let i = start;
  let text = "";
  let dynamic = false;
  while (i < src.length && src[i] !== '"') {
    const step = readDoubleQuotedStep(src, i);
    text += step.text;
    if (step.dynamic) dynamic = true;
    i = step.next;
  }
  return { text, dynamic, next: i + 1 };
}

type LexState = {
  toks: Tok[];
  heredocs: Heredoc[];
  wantDelim: boolean | null;
  text: string;
  started: boolean;
  dynamic: boolean;
  quoted: boolean;
};

function flushToken(st: LexState): void {
  if (st.started) {
    st.toks.push({ text: st.text, dynamic: st.dynamic });
    if (st.wantDelim !== null) st.heredocs.push({ delim: st.text, strip: st.wantDelim });
    st.wantDelim = null;
  }
  st.text = "";
  st.started = false;
  st.dynamic = false;
  st.quoted = false;
}

function lexOperatorOrChar(src: string, i: number, c: string, st: LexState): number {
  const op = OPS.find((o) => src.startsWith(o, i));
  if (!op) {
    st.text += c;
    st.started = true;
    return i + 1;
  }
  // `2>file`: the digits name a file descriptor, not a word.
  if ((op[0] === ">" || op[0] === "<") && st.started && !st.quoted && !st.dynamic && /^\d+$/.test(st.text)) {
    st.text = "";
    st.started = false;
  } else {
    flushToken(st);
  }
  st.toks.push({ op });
  if (op === "<<" || op === "<<-") st.wantDelim = op === "<<-";
  return i + op.length;
}

function lexQuotedOrExpansion(src: string, i: number, c: string, st: LexState): number | null {
  if (c === "\\") {
    if (src[i + 1] !== "\n") {
      st.text += src[i + 1] ?? "";
      st.started = true;
      st.quoted = true;
    }
    return i + 2;
  }
  if (c === "'") {
    const end = src.indexOf("'", i + 1);
    const e = end < 0 ? src.length : end;
    st.text += src.slice(i + 1, e);
    st.started = true;
    st.quoted = true;
    return e + 1;
  }
  if (c === '"') {
    const q = readDoubleQuoted(src, i + 1);
    st.text += q.text;
    st.started = true;
    st.quoted = true;
    if (q.dynamic) st.dynamic = true;
    return q.next;
  }
  if (c === "$" || c === "`") {
    const j = skipExpansion(src, i);
    st.dynamic = true;
    st.started = true;
    st.text += src.slice(i, j);
    return j;
  }
  return null;
}

function lexStep(src: string, i: number, c: string, st: LexState): number {
  if (c === "\n") {
    flushToken(st);
    st.toks.push({ op: "\n" });
    return skipHeredocs(src, i + 1, st.heredocs.splice(0));
  }
  if (c === " " || c === "\t") {
    flushToken(st);
    return i + 1;
  }
  if (c === "#" && !st.started) {
    const end = src.indexOf("\n", i);
    return end < 0 ? src.length : end;
  }
  if (src.startsWith("((", i) && !st.started) {
    const end = src.indexOf("))", i + 2);
    return end < 0 ? src.length : end + 2;
  }
  return lexQuotedOrExpansion(src, i, c, st) ?? lexOperatorOrChar(src, i, c, st);
}

/** Shell tokens: words and operators. Comments, `(( … ))` arithmetic and here-document bodies are dropped. */
function lex(src: string): Tok[] {
  const st: LexState = {
    toks: [],
    heredocs: [],
    wantDelim: null,
    text: "",
    started: false,
    dynamic: false,
    quoted: false,
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === undefined) break;
    i = lexStep(src, i, c, st);
  }
  flushToken(st);
  return st.toks;
}

type Simple = { words: Word[]; writes: Word[] };

function isRedirectOp(op: string): boolean {
  return WRITE_REDIRECTS.has(op) || READ_REDIRECTS.has(op);
}

function consumeRedirect(op: string, next: Tok | undefined, cur: Simple): boolean {
  if (!next || isOp(next)) return false;
  const dup = op === ">&" && /^(\d+|-)$/.test(next.text);
  if (WRITE_REDIRECTS.has(op) && !dup) cur.writes.push(next);
  return true;
}

/** Simple commands in order, split at `;`, `&&`, `||`, `|`, `&`, newlines and parentheses; `writes` are its output redirections. */
function simpleCommands(toks: Tok[]): Simple[] {
  const out: Simple[] = [];
  let cur: Simple = { words: [], writes: [] };
  const end = () => {
    // `[[ a > b ]]` compares; it writes nothing.
    if (cur.words[0]?.text === "[[") cur.writes = [];
    if (cur.words.length || cur.writes.length) out.push(cur);
    cur = { words: [], writes: [] };
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!t) continue;
    if (!isOp(t)) cur.words.push(t);
    else if (isRedirectOp(t.op)) {
      if (consumeRedirect(t.op, toks[i + 1], cur)) i++;
    } else end();
  }
  end();
  return out;
}

/** The arguments that are not options (all of them after `--`); `valued` options take the next word as their value. */
function positionals(args: Word[], valued: ReadonlySet<string> = NONE): Word[] {
  const out: Word[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a) continue;
    if (a.text === "--") return [...out, ...args.slice(i + 1)];
    if (a.text.startsWith("-") && a.text !== "-" && !a.dynamic) {
      if (valued.has(a.text)) i++;
    } else out.push(a);
  }
  return out;
}

/** The value of the first of `names` given (`-o x`, `--output x`, `--output=x`). */
function optionValue(args: Word[], names: string[]): Word | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a) continue;
    if (names.includes(a.text)) return args[i + 1];
    const long = names.find((n) => n.startsWith("--") && a.text.startsWith(`${n}=`));
    if (long) return { text: a.text.slice(long.length + 1), dynamic: a.dynamic };
  }
  return undefined;
}

/** Options that take a value, per command whose operands are all written. */
const OPERAND_WRITERS: Record<string, ReadonlySet<string>> = {
  rm: NONE,
  rmdir: NONE,
  unlink: NONE,
  tee: NONE,
  mkdir: new Set(["-m", "--mode"]),
  touch: new Set(["-d", "--date", "-t", "-r", "--reference"]),
  truncate: new Set(["-s", "--size", "-r", "--reference"]),
  shred: new Set(["-n", "--iterations", "-s", "--size"]),
};
/** Commands whose last operand is the destination. */
const DEST_WRITERS: ReadonlySet<string> = new Set(["cp", "mv", "install", "ln"]);
const DEST_VALUED: ReadonlySet<string> = new Set(["-m", "--mode", "-o", "--owner", "-g", "--group", "-S", "--suffix"]);
const PATCH_VALUED: ReadonlySet<string> = new Set([
  "-p",
  "-i",
  "--input",
  "-d",
  "--directory",
  "-o",
  "--output",
  "-F",
  "--fuzz",
  "-B",
  "-z",
  "-r",
  "-V",
  "-D",
]);
const GIT_VALUED: ReadonlySet<string> = new Set(["-c", "--git-dir", "--work-tree", "--namespace"]);
const GIT_APPLY_READONLY: readonly string[] = ["--check", "--stat", "--numstat", "--summary", "--cached"];
const SHELLS: ReadonlySet<string> = new Set(["sh", "bash", "zsh", "dash", "ksh"]);

function expandTilde(text: string, home: string | undefined): string | null {
  if (text === "~" || text.startsWith("~/")) return home ? home + text.slice(1) : null;
  if (text.startsWith("~")) return null;
  return text;
}

function resolveWordPath(w: Word | undefined, base: string | null, home: string | undefined): string | null {
  if (!w || w.dynamic || w.text === "" || w.text === "-") return null;
  const p = expandTilde(w.text, home);
  if (p === null) return null;
  if (isAbsolute(p)) return p;
  return base === null ? null : join(base, p);
}

function stripCommandPrefixes(initial: Word[]): Word[] {
  let words = initial;
  for (;;) {
    while (words[0] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0].text)) words = words.slice(1);
    if (!words[0] || words[0].dynamic || !WRAPPERS.has(words[0].text)) break;
    words = words.slice(1);
    while (words[0]?.text.startsWith("-")) words = words.slice(1);
  }
  return words;
}

function isScriptValueFlag(t: string, takesScript: RegExp): boolean {
  return t === "--expression" || t === "--file" || takesScript.test(t);
}

function isInlineScriptFlag(t: string): boolean {
  return t.startsWith("--expression=") || t.startsWith("--file=");
}

function hasInPlaceFlag(args: Word[]): boolean {
  return args.some((a) => /^-[A-Za-z]*i/.test(a.text) || a.text.startsWith("--in-place"));
}

function isOperandWord(t: string): boolean {
  return !t.startsWith("-") || t === "-";
}

function skipScriptFlag(t: string, i: number, takesScript: RegExp): number | null {
  if (isScriptValueFlag(t, takesScript)) return i + 1;
  if (isInlineScriptFlag(t)) return i;
  return null;
}

function collectSedPerlTargets(name: "sed" | "perl", args: Word[], add: (...ws: (Word | undefined)[]) => void): void {
  if (!hasInPlaceFlag(args)) return;
  // `-e X`, `-ne X`, `-f X` give the script; without one, the first operand is the script.
  const takesScript = name === "sed" ? /^-[A-Za-z]*[ef]$/ : /^-[A-Za-z]*[eE]$/;
  let script = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a) continue;
    const t = a.text;
    if (t === "--") {
      add(...args.slice(i + 1));
      return;
    }
    const skipped = skipScriptFlag(t, i, takesScript);
    if (skipped !== null) {
      script = true;
      i = skipped;
      continue;
    }
    if (!isOperandWord(t)) continue;
    if (script) add(a);
    else script = true;
  }
}

function collectPatchTargets(
  args: Word[],
  dir: string | null,
  home: string | undefined,
  push: (p: string | null) => void,
): void {
  if (args.some((a) => a.text === "--dry-run")) return;
  const out = optionValue(args, ["-o", "--output"]);
  const d = optionValue(args, ["-d", "--directory"]);
  const base = d ? resolveWordPath(d, dir, home) : dir;
  const file = positionals(args, PATCH_VALUED)[0];
  if (out) push(resolveWordPath(out, dir, home));
  else if (file) push(resolveWordPath(file, base, home));
  else if (base !== null) push(base || ".");
}

function parseGitSubcommand(
  args: Word[],
  dir: string | null,
  home: string | undefined,
): { base: string | null; sub: string | undefined; rest: Word[] } {
  let base = dir;
  let i = 0;
  for (; i < args.length; i++) {
    const arg = args[i];
    if (!arg?.text.startsWith("-")) break;
    if (arg.text === "-C") base = resolveWordPath(args[++i], base, home);
    else if (GIT_VALUED.has(arg.text)) i++;
  }
  return { base, sub: args[i]?.text, rest: args.slice(i + 1) };
}

function collectGitTargets(
  args: Word[],
  dir: string | null,
  home: string | undefined,
  push: (p: string | null) => void,
): void {
  const { base, sub, rest } = parseGitSubcommand(args, dir, home);
  if (sub === "apply" || sub === "am") {
    const readOnly = sub === "apply" && rest.some((a) => GIT_APPLY_READONLY.includes(a.text));
    if (!readOnly && base !== null) push(base || ".");
  } else if (sub === "mv") {
    const ops = positionals(rest);
    if (ops.length >= 2) push(resolveWordPath(ops.at(-1), base, home));
  } else if (sub === "rm" && !rest.some((a) => a.text === "--cached")) {
    for (const w of positionals(rest)) push(resolveWordPath(w, base, home));
  }
}

function collectDestTargets(args: Word[], add: (...ws: (Word | undefined)[]) => void): void {
  const into = optionValue(args, ["-t", "--target-directory"]);
  const ops = positionals(args, DEST_VALUED);
  if (into) add(into);
  else if (ops.length >= 2) add(ops.at(-1));
}

function collectSimpleTargets(
  name: string,
  args: Word[],
  dir: string | null,
  home: string | undefined,
  push: (p: string | null) => void,
  add: (...ws: (Word | undefined)[]) => void,
): void {
  const operandValued = OPERAND_WRITERS[name];
  if (operandValued) {
    add(...positionals(args, operandValued));
    return;
  }
  if (DEST_WRITERS.has(name)) {
    collectDestTargets(args, add);
    return;
  }
  switch (name) {
    case "sed":
    case "perl":
      collectSedPerlTargets(name, args, add);
      return;
    case "dd":
      for (const a of args) if (a.text.startsWith("of=")) add({ text: a.text.slice(3), dynamic: a.dynamic });
      return;
    case "curl":
      add(optionValue(args, ["-o", "--output"]));
      return;
    case "wget":
      add(optionValue(args, ["-O", "--output-document"]));
      return;
    case "patch":
      collectPatchTargets(args, dir, home, push);
      return;
    case "git":
      collectGitTargets(args, dir, home, push);
      return;
  }
}

function nestedShellScript(args: Word[]): string | null {
  const c = args.findIndex((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a.text));
  return c >= 0 ? (args[c + 1]?.text ?? null) : null;
}

function resolveCdTarget(args: Word[], dir: string | null, home: string | undefined): string | null {
  const to = positionals(args)[0];
  return !to || to.text === "~" ? (home ?? null) : resolveWordPath(to, dir, home);
}

/**
 * The files and folders a Bash command plainly writes, for the mixed-pick gate: output redirections,
 * `tee`, `cp`/`mv`/`install`/`ln` destinations, `rm`/`touch`/`mkdir`/`truncate` operands, `sed -i` and
 * `perl -i` files, `dd of=`, `curl -o`, `wget -O`, `patch`, `git apply`/`am` (the repository folder),
 * `git mv`/`rm`, and the same inside `sh -c '…'` and `eval`. `cd` is followed, so a relative path is read
 * from where the command is by then; a relative path is returned relative to the folder the command
 * starts in (Claude Code's Bash keeps its folder inside the project). A path vc cannot know (one with
 * `$x` or `$(…)` in it, a `cd` to one) is left out, and so is any write it does not recognise
 * (`npm run build`, `python -c`, `find -delete`): the gate fails open, as it does on its own errors.
 */
export function bashWriteTargets(command: string, home: string | undefined = process.env.HOME): string[] {
  const targets: string[] = [];
  const push = (p: string | null) => {
    if (p !== null) targets.push(p);
  };
  const stepCommand = (cmd: Simple, dir: string | null, depth: number): string | null => {
    const add = (...ws: (Word | undefined)[]) => {
      for (const w of ws) push(resolveWordPath(w, dir, home));
    };
    add(...cmd.writes);
    const words = stripCommandPrefixes(cmd.words);
    const head = words[0];
    if (!head || head.dynamic) return dir;
    const name = basename(head.text);
    const args = words.slice(1);
    if (name === "cd") return resolveCdTarget(args, dir, home);
    if (depth < 3 && name === "eval") return walk(args.map((a) => a.text).join(" "), dir, depth + 1);
    if (depth < 3 && SHELLS.has(name)) {
      const script = nestedShellScript(args);
      if (script !== null) walk(script, dir, depth + 1);
      return dir;
    }
    collectSimpleTargets(name, args, dir, home, push, add);
    return dir;
  };
  /** Reads `src` from `start` ("" is the starting folder, null unknown); returns the folder it ends in. */
  const walk = (src: string, start: string | null, depth: number): string | null => {
    let dir = start;
    for (const cmd of simpleCommands(lex(src))) dir = stepCommand(cmd, dir, depth);
    return dir;
  };
  walk(command, "", 0);
  return targets;
}
