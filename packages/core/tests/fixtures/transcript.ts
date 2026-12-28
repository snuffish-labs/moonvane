import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Entry = Record<string, unknown> & { uuid: string };

/** A Claude Code transcript as it is written, an entry a minute from 10:00 UTC. */
export class TranscriptFile {
  readonly id = randomUUID();
  readonly #entries: Entry[] = [];
  #parent: string | null = null;

  constructor(readonly cwd: string) {}

  #put(type: string, more: object): string {
    const at = Date.UTC(2026, 11, 28, 10, this.#entries.length);
    const links = { uuid: randomUUID(), parentUuid: this.#parent, sessionId: this.id, cwd: this.cwd };
    const entry = { ...links, type, isSidechain: false, timestamp: new Date(at).toISOString(), ...more };
    this.#entries.push(entry);
    this.#parent = entry.uuid;
    return entry.uuid;
  }

  you = (text: string) => this.#put("user", { message: { role: "user", content: text } });

  claude = (text: string) =>
    this.#put("assistant", {
      message: { id: randomUUID(), role: "assistant", model: "opus", content: [{ type: "text", text }] },
    });

  /** Goes on from `uuid`, so what came after it is a branch left behind. */
  goBackTo(uuid: string): void {
    this.#parent = uuid;
  }

  /** Compacts; `kept` are the newest messages, which Claude Code keeps word for word after the summary. */
  compact(summary: string, kept: string[] = []): string {
    const last = this.#parent;
    this.#parent = null;
    const summaryId = randomUUID();
    const preserved = kept.length > 0 && {
      preservedSegment: { headUuid: kept[0], anchorUuid: summaryId, tailUuid: kept.at(-1) },
      preservedMessages: { anchorUuid: summaryId, uuids: kept, allUuids: kept },
    };
    this.#put("system", {
      ...{ subtype: "compact_boundary", content: "Conversation compacted", logicalParentUuid: last },
      compactMetadata: { trigger: "manual", preTokens: 142_000, postTokens: 18_000, ...preserved },
    });
    const content =
      "This session is being continued from a previous conversation that ran out of context. The summary below covers " +
      `the earlier portion of the conversation.\n\n<system-reminder>\nBe brief\n</system-reminder>\nSummary:\n${summary}\n\n` +
      "If you need specific details from before compaction (like exact code), read the full transcript at: /x.jsonl\n\n" +
      "The messages after this summary are the most recent messages from before compaction, kept verbatim.";
    this.#put("user", {
      ...{ uuid: summaryId, isCompactSummary: true, isVisibleInTranscriptOnly: true },
      message: { role: "user", content },
    });
    return summaryId;
  }

  /** Saves it where Claude Code keeps the sessions of `folder`, with `rest` after its last line. */
  save(home: string, { folder = this.cwd, rest = "" } = {}): string {
    const dir = join(home, ".claude", "projects", folder.replace(/[^a-zA-Z0-9]/g, "-"));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${this.id}.jsonl`), this.#entries.map((e) => `${JSON.stringify(e)}\n`).join("") + rest);
    return this.id;
  }
}
