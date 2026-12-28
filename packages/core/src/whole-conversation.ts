// A session's conversation as you had it. After a compact the Agent SDK's reader starts at Claude's summary, so what
// came before is read from the session's own transcript.

import { createReadStream } from "node:fs";
import type { SessionMessage, SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";
import { findTranscript } from "./cwd.js";

/** What Claude Code writes down as it compacts: when, and the tokens before and after. */
type Boundary = SessionStoreEntry & { subtype?: unknown; timestamp?: unknown; compactMetadata?: unknown };

const isSummary = (m: SessionMessage) => (m as { isCompactSummary?: unknown }).isCompactSummary === true;

const CHUNK = 1024 * 1024;

/** The entries of a transcript that stand in its conversation. Read in pieces, as a long session's file is large. */
async function entriesOf(file: string): Promise<Boundary[]> {
  const out: Boundary[] = [];
  const keep = (line: string) => {
    if (!line.includes('"parentUuid"')) return;
    try {
      out.push(JSON.parse(line) as Boundary);
    } catch {
      // Cut off by a quit while it was written, and Claude Code may have gone on after it.
    }
  };
  let rest = "";
  for await (const chunk of createReadStream(file, { encoding: "utf8", highWaterMark: CHUNK })) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop() ?? "";
    lines.forEach(keep);
  }
  keep(rest);
  return out;
}

/** The conversation Claude Code goes on with, from Claude's newest summary where it was compacted. */
export async function newestPart(id: string): Promise<SessionMessage[]> {
  const { getSessionMessages } = await import("@anthropic-ai/claude-agent-sdk");
  return getSessionMessages(id);
}

/**
 * All of the conversation, oldest first, with each compact's summary where it was made and its `compactMetadata` on
 * it. The SDK links the messages, so what a rewind left behind stays out.
 */
export async function wholeConversation(id: string): Promise<SessionMessage[]> {
  const { getSessionMessages } = await import("@anthropic-ai/claude-agent-sdk");
  let part = await getSessionMessages(id, { includeSystemMessages: true });
  const parts = [part];
  let entries = part.some(isSummary) ? await entriesOf(findTranscript(id)) : [];
  const compacts = new Map<string, unknown>();
  for (;;) {
    const ids = new Set(part.map((m) => m.uuid));
    const at = entries.findIndex((e) => e.subtype === "compact_boundary" && ids.has(e.uuid ?? ""));
    if (at === -1) break;
    compacts.set(entries[at]?.uuid ?? "", entries[at]?.compactMetadata);
    entries = entries.slice(0, at);
    const before = entries;
    // The reader follows the links in what `load` gives it, and never writes.
    const sessionStore = { append: () => Promise.resolve(), load: () => Promise.resolve(before) };
    part = await getSessionMessages(id, { includeSystemMessages: true, sessionStore });
    parts.unshift(part);
  }
  // A compact can keep the newest messages word for word, and they then stand after its summary too.
  const seen = new Set<string>();
  return parts.flat().flatMap((m, i, all) => {
    if (m.type === "system" || seen.has(m.uuid)) return [];
    seen.add(m.uuid);
    return [isSummary(m) ? { ...m, compactMetadata: compacts.get(all[i - 1]?.uuid ?? "") } : m];
  });
}
