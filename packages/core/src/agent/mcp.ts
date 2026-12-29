// The MCP servers of a running session, as Claude Code reports them: whether each works, why not, and its tools.

import type { McpServerStatus, Query } from "@anthropic-ai/claude-agent-sdk";
import type { McpServerInfo } from "../protocol.js";

/** Claude Code sends nothing when a server's status changes, so one that is about to change is asked about this often. */
const AGAIN_MS = 1000;
/** How long a server that was just added is looked for. */
const FOUND_MS = 3000;
/** How long a sign-in in the browser is waited for. */
const SIGN_IN_MS = 5 * 60_000;

/** The SDK has this method but doesn't type it (decision 2100). */
type SignsIn = { mcpAuthenticate?: (name: string) => Promise<unknown> };

/** What the window may know of a server. Its `config` stays here: headers and addresses can hold keys. */
function infoOf(s: McpServerStatus): McpServerInfo {
  return {
    name: s.name,
    status: s.status,
    ...(s.error ? { error: s.error } : {}),
    from: s.source ?? s.scope ?? null,
    tools: (s.tools ?? []).map(({ name, annotations }) => ({
      name,
      ...(annotations?.destructive ? { does: "changes" } : annotations?.readOnly ? { does: "reads" } : {}),
    })),
  };
}

/** MoonVane's own servers run in this process, and only the host can add one that does. An older Claude Code has no `source`. */
const isOwn = (s: McpServerStatus) => s.source === "sdk" || s.config?.type === "sdk";

/**
 * The page a sign-in opens: on the web, or on this computer for a server that runs here. Null when what Claude Code has
 * kept was enough to sign in with.
 */
function signInPage(answer: unknown): string | null {
  const { authUrl, requiresUserAction } = (answer ?? {}) as { authUrl?: unknown; requiresUserAction?: unknown };
  if (requiresUserAction === false) return null;
  const url = typeof authUrl === "string" ? URL.parse(authUrl) : null;
  const here = url?.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!url || !(url.protocol === "https:" || here)) throw new Error("The server gave no page to sign in on.");
  return url.href;
}

/** Reads a session's MCP servers and acts on them. It lives as long as the session's query. */
export class McpServers {
  private last = "";
  private asking: Promise<void> | null = null;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Being started again: Claude Code goes on saying that they failed. */
  private trying = new Set<string>();
  /** Sign-ins under way in the browser, and until when they are waited for. */
  private signingIn = new Map<string, number>();

  constructor(
    private query: () => Query,
    private changed: (servers: McpServerInfo[]) => void,
  ) {}

  /** Asks how the servers do, and goes on asking while one is about to change. Rejects when Claude Code can't say. */
  refresh(): Promise<void> {
    this.asking ??= this.ask().finally(() => {
      this.asking = null;
    });
    return this.asking;
  }

  private async ask(): Promise<void> {
    clearTimeout(this.timer);
    const all = (await this.query().mcpServerStatus()).filter((s) => !isOwn(s)).map(infoOf);
    const servers = all.map((s): McpServerInfo => {
      if (!this.trying.has(s.name)) return s;
      const { error: _, ...rest } = s;
      return { ...rest, status: "pending" };
    });
    const now = JSON.stringify(servers);
    if (now !== this.last) this.changed(servers);
    this.last = now;
    for (const [name, until] of this.signingIn) {
      const waits = servers.some((s) => s.name === name && s.status === "needs-auth");
      if (!waits || Date.now() > until) this.signingIn.delete(name);
    }
    if (!this.signingIn.size && !servers.some((s) => s.status === "pending")) return;
    this.askAgain();
  }

  private askAgain(): void {
    if (this.closed) return;
    clearTimeout(this.timer);
    // One answer that doesn't come says nothing of the next.
    this.timer = setTimeout(() => void this.refresh().catch(() => this.askAgain()), AGAIN_MS);
  }

  /** Starts a server again. One that fails again says why in its own `error`. */
  async retry(name: string): Promise<void> {
    this.trying.add(name);
    try {
      await this.refresh();
      await this.query().reconnectMcpServer(name);
    } finally {
      this.trying.delete(name);
      await this.reread();
    }
  }

  /**
   * Starts a server that was added to Claude Code's files after this session began. Claude Code reads them anew a
   * moment later, so one it doesn't find yet is asked for again.
   */
  async start(name: string): Promise<void> {
    const until = Date.now() + FOUND_MS;
    try {
      for (;;) {
        try {
          return await this.query().reconnectMcpServer(name);
        } catch (e) {
          if (!String(e).includes(`Server not found: ${name}`)) throw e;
          if (Date.now() > until)
            throw new Error("It is added, but this session doesn't load it. Start a new session.");
        }
        await new Promise((resolve) => setTimeout(resolve, AGAIN_MS / 4));
      }
    } finally {
      await this.reread();
    }
  }

  /** Turns a server on or off. Claude Code keeps it for the folder, also for the terminal. */
  async turn(name: string, on: boolean): Promise<void> {
    try {
      await this.query().toggleMcpServer(name, on);
    } finally {
      await this.reread();
    }
  }

  /**
   * The page to sign in on, or null when none is needed. Claude Code waits for the answer itself and then connects the
   * server.
   */
  async signIn(name: string): Promise<string | null> {
    const q: Query & SignsIn = this.query();
    if (!q.mcpAuthenticate) throw new Error("This Claude Code can't sign in from here. Use /mcp in a terminal.");
    const page = signInPage(await q.mcpAuthenticate(name));
    this.signingIn.set(name, Date.now() + SIGN_IN_MS);
    // Not waited for: the page opens only shortly after the click that asked for it.
    this.askAgain();
    return page;
  }

  /** A reading from after now: one under way may be from before the change. */
  private async reread(): Promise<void> {
    await this.asking?.catch(() => undefined);
    await this.refresh();
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.signingIn.clear();
  }
}
