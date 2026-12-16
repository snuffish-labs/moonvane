import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { CAPS, HOST_SESSION_ID, PERMISSION_MODES, appContinueUrl, type BackTo, type ReturnTarget, type VcPermissionMode } from "../../shared/protocol.js";

export class UsageError extends Error {}

/** Modes `vc` accepts; bypassPermissions and dontAsk are left out on purpose (shared with the switcher). */
export { PERMISSION_MODES, type VcPermissionMode } from "../../shared/protocol.js";

export type VcArgs = {
  fork: string | null;
  /** Resume the last vc session of this folder (`--continue`). */
  continue: boolean;
  /** With --continue: resume in place even after Back to CLI. */
  force: boolean;
  brief: string | null;
  port: number;
  help: boolean;
  permissionMode: VcPermissionMode | null;
  /** `--return-to`: where Back hands the session over; null: detected from how vc was started (returnTargetOf). */
  returnTo: ReturnTarget | null;
  /** `--back-to`: with --fork, which session Back hands over; null: the original. */
  backTo: BackTo | null;
<<<<<<< HEAD
};

export const USAGE = `Usage: vc [--fork <session-id> | --continue [--force]] [--brief <text|path>] [--port <n>] [--permission-mode <mode>] [--return-to cli|desktop] [--back-to original|copy]
=======
  /** `--dev`: rebuild src/web and src/runtime on save and reload the open pages. */
  dev: boolean;
};

export const USAGE = `Usage: vc [--fork <session-id> | --continue [--force]] [--brief <text|path>] [--no-open] [--port <n>] [--permission-mode <mode>] [--return-to cli|desktop] [--back-to original|copy] [--dev]
>>>>>>> origin/main

  --fork <id>     Continue a Claude Code session in the browser as a copy; the original is left as it was, and
                  ⟲ Back returns to it with a hand-back note (handback.md) of what was decided.
  --continue      Resume the last vc session of this folder in place. After Back to CLI it forks instead,
                  since the terminal may be using that session; --force resumes it in place anyway.
  --brief <x>     First message to Claude: text, or a path to a file holding it.
  --port <n>      Port on 127.0.0.1 (default: any free port).
  --permission-mode <mode>
                  ${PERMISSION_MODES.join(" | ")}; default: your settings' defaultMode.
                  "default" asks before every tool your rules don't allow.
  --return-to <x> Where ⟲ Back hands the session over: cli (a claude --resume command) or desktop (opens it
                  in the Claude desktop app). Default: desktop when vc is started from a desktop-app session
                  (CLAUDE_CODE_ENTRYPOINT=claude-desktop), else cli.
  --back-to <x>   With --fork: original (default) returns to the session vc was started from; copy hands
                  over vc's copy instead, and the original is then the older one.

vc always binds 127.0.0.1; there is no --host.`;

export function parseArgs(argv: string[]): VcArgs {
<<<<<<< HEAD
  const out: VcArgs = { fork: null, continue: false, force: false, brief: null, port: 0, help: false, permissionMode: null, returnTo: null, backTo: null };
=======
  const out: VcArgs = { fork: null, continue: false, force: false, brief: null, open: true, port: 0, help: false, permissionMode: null, returnTo: null, backTo: null, dev: false };
>>>>>>> origin/main
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const eq = a.startsWith("--") ? a.indexOf("=") : -1;
    const flag = eq > 0 ? a.slice(0, eq) : a;
    const inline = eq > 0 ? a.slice(eq + 1) : undefined;
    const take = (): string => {
      if (inline !== undefined) return inline;
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) throw new UsageError(`${flag} needs a value`);
      i++;
      return v;
    };
    switch (flag) {
      case "--fork":
        out.fork = take();
        break;
      case "--brief":
        out.brief = take();
        break;
      case "--port": {
        const p = Number(take());
        if (!Number.isInteger(p) || p < 0 || p > 65535) throw new UsageError("--port must be 0-65535");
        out.port = p;
        break;
      }
      case "--permission-mode": {
        const m = take();
        if (!(PERMISSION_MODES as readonly string[]).includes(m)) throw new UsageError(`--permission-mode must be one of: ${PERMISSION_MODES.join(", ")}`);
        out.permissionMode = m as VcPermissionMode;
        break;
      }
      case "--return-to": {
        const t = take();
        if (t !== "cli" && t !== "desktop") throw new UsageError("--return-to must be cli or desktop");
        out.returnTo = t;
        break;
      }
      case "--back-to": {
        const t = take();
        if (t !== "original" && t !== "copy") throw new UsageError("--back-to must be original or copy");
        out.backTo = t;
        break;
      }
      case "--continue":
        out.continue = true;
        break;
      case "--force":
        out.force = true;
        break;
      case "--host":
        throw new UsageError("vc binds 127.0.0.1 only; --host is not supported.");
      case "-h":
      case "--help":
        out.help = true;
        break;
      default:
        throw new UsageError(`Unknown argument: ${a}`);
    }
  }
  if (out.continue && out.fork) throw new UsageError("--continue and --fork cannot be used together");
  if (out.force && !out.continue) throw new UsageError("--force only goes with --continue");
  return out;
}

/**
 * Where Back returns to: `--return-to`, else the desktop app when vc was started from one of its
 * sessions (it sets CLAUDE_CODE_ENTRYPOINT=claude-desktop for the commands it runs), else the terminal.
 */
export function returnTargetOf(flag: ReturnTarget | null, env: NodeJS.ProcessEnv = process.env): ReturnTarget {
  return flag ?? (env.CLAUDE_CODE_ENTRYPOINT === "claude-desktop" ? "desktop" : "cli");
}

/**
 * The desktop link that opens the original session in place: vc forks the desktop session it was started
 * from, whose host id the app passes to its commands (CLAUDE_CODE_HOST_SESSION_ID=local_<id>). Null for
 * another session, or outside the app: Back then uses the resume link.
 */
export function originAppUrlOf(fork: string | null, env: NodeJS.ProcessEnv = process.env): string | null {
  const host = env.CLAUDE_CODE_HOST_SESSION_ID;
  if (!fork || env.CLAUDE_CODE_SESSION_ID !== fork || !host || !HOST_SESSION_ID.test(host)) return null;
  return appContinueUrl(host);
}

/** `--brief` is a file when such a file exists, else the text itself. */
export function readBrief(brief: string): string {
  let text = brief;
  if (existsSync(brief) && statSync(brief).isFile()) text = readFileSync(brief, "utf8");
  if (!text.trim()) throw new UsageError("--brief is empty");
  if (text.length > CAPS.message) throw new UsageError(`--brief is longer than ${CAPS.message} characters`);
  return text;
}

/** null when the build is there, else the message `vc` prints before exiting 1. */
export function missingBuild(root: string): string | null {
  const needed = [join(root, "dist", "web", "index.html"), join(root, "dist", "runtime", "runtime.js"), join(root, "dist", "runtime", "live.js")];
  if (needed.every((f) => existsSync(f))) return null;
  return `vc: the web app is not built on this machine.\nBuild it once:\n  npm --prefix ${root} ci\n  npm --prefix ${root} run build`;
}
