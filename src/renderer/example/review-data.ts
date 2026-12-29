import type { FileDiff, Hunk } from "@moonvane/core";
import type { ReviewScope } from "../../main/sessions/review.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { MoonVaneBridge } from "../../shared/ipc.js";
import type { BridgeData } from "./bridge.js";
import { FOLDER, hello, start as shop, started, TASK } from "./demo-data.js";
import { allocator } from "./diff-data.js";
import { say } from "./start.js";

// What Claude changed in the demonstrations of the group Reviewing Claude's changes, and git's answers about it.

const changes = shop.diffs;

/** The lines of each file above and below its one change, which show once they are asked for. */
const AROUND: Record<string, [above: string, below: string]> = {
  "src/settings/Appearance.tsx": [
    `import { Section } from "../ui/Section";
import { Switch } from "../ui/Switch";
import { ThemePicker } from "./ThemePicker";
import { useSettings } from "./useSettings";

/**
 * How the shop looks to the person signed in. It is kept with their
 * account, so it is the same on every computer they use.
 */

/** Settings, Appearance. */`,
    `  );
}`,
  ],
  "src/settings/useSettings.ts": [
    `import { useEffect } from "react";
import { useStored } from "./useStored";

export type Theme = "light" | "dark" | "system";

/** What the person signed in chose. */
export function useSettings() {`,
    "}",
  ],
};
/** A file as it is now, by its blob, as git has it. */
function linesOf(blob: string): string[] {
  const file = changes.find((f) => f.blob === blob);
  if (!file) throw new Error(`The example has no ${blob}`);
  const [above, below] = AROUND[file.path] ?? [];
  const now = file.hunks.flatMap((h) => h.lines.filter((l) => l.kind !== "del").map((l) => l.text));
  return [...(above?.split("\n") ?? []), ...now, ...(below?.split("\n") ?? [])];
}

const first = hello(FOLDER, TASK, 92_000, false);
const said = (id: string, role: "user" | "assistant", content: string) => ({
  ...{ id, role },
  parts: [{ type: "text", content }],
});
let messages = [
  ...first.messages,
  said("a1", "assistant", "Appearance has a dark mode switch now, and a test turns it on."),
];

/** A window with one session, idle after the switch was added. */
export const switchAdded = (more: Partial<SessionInfo> = {}, data: Partial<BridgeData> = {}): BridgeData => ({
  ...shop,
  sessions: [{ ...started, ...more }],
  said: { [started.id]: [{ ...first, messages }] },
  ...data,
});

/** The session host takes the review that was sent, and Claude does what it asks and says `answer`. */
export function takesReview(answer: string): void {
  const all = (window as unknown as { heard: [string, { type: string; text?: string }][] }).heard;
  const sent = all.findLast(([, { type }]) => type === "send")?.[1].text;
  if (!sent) throw new Error("The session never heard the review.");
  messages = [...messages, said(`u${messages.length}`, "user", sent), said(`a${messages.length}`, "assistant", answer)];
  say(started.id, { type: "chunk", chunk: { type: "MESSAGES_SNAPSHOT", messages, timestamp: Date.now() } });
}

/** The changes to the files whose path has one of `names`. */
export const changed = (...names: string[]) => changes.filter((f) => names.some((name) => f.path.includes(name)));

const LABEL = 'label="Dark theme"';
/** The changes once Claude called the switch Dark theme, and that alone as a change since then. */
export const renamed = (): FileDiff[] =>
  changes.map((f) => ({
    ...f,
    blob: f.path.endsWith("Appearance.tsx") ? "blob-renamed" : f.blob,
    hunks: f.hunks.map((h) => ({
      ...h,
      lines: h.lines.map((l) => ({ ...l, text: l.text.replace('label="Dark mode"', LABEL) })),
    })),
  }));
export const rename: FileDiff = {
  ...{ path: "src/settings/Appearance.tsx", status: "modified", binary: false, added: 1, removed: 1 },
  blob: "blob-renamed",
  hunks: [
    {
      ...{ oldStart: 16, oldLines: 3, newStart: 16, newLines: 3, section: "export function Appearance() {" },
      lines: [
        { kind: "context", text: "      <Switch", old: 16, new: 16 },
        { kind: "del", text: '        label="Dark mode"', old: 17 },
        { kind: "add", text: `        ${LABEL}`, new: 17 },
        { kind: "context", text: '        checked={theme === "dark"}', old: 18, new: 18 },
      ],
    },
  ],
};

/** A repository whose review main reads: what each scope has, until a hunk is taken out or the review is sent. */
export function repository(now: Partial<Record<ReviewScope, FileDiff[]>> = {}) {
  let all = changes;
  const scopes = { ...now };
  const out = (files: FileDiff[], path: string, hunk: Hunk) =>
    files.flatMap((f) => {
      const hunks = f.hunks.filter((h) => f.path !== path || h.oldStart !== hunk.oldStart);
      return hunks.length > 0 ? [{ ...f, hunks }] : [];
    });
  return {
    answers: ({ review }: MoonVaneBridge) => {
      review.diff = async (_session, scope) => scopes[typeof scope === "object" ? "parted" : scope] ?? all;
      review.lines = async (_session, blob) => linesOf(blob);
      review.reviewed = async () => {
        scopes.review = [];
      };
      review.revert = async (_session, path, hunk) => {
        all = out(all, path, hunk);
      };
      review.edit = async (_session, path, { lines }) => {
        const [was, is] = (["del", "add"] as const).map((kind) => lines.filter((l) => l.kind === kind));
        // The example changes lines, and adds or takes away none.
        const mine = (text: string) => is?.[was?.findIndex((l) => l.text === text) ?? -1]?.text ?? text;
        all = all.map((f) =>
          f.path === path
            ? {
                ...f,
                hunks: f.hunks.map((h) => ({
                  ...h,
                  lines: h.lines.map((l) => (l.kind === "del" ? l : { ...l, text: mine(l.text) })),
                })),
              }
            : f,
        );
      };
    },
    /** Claude goes on: what a scope has from now on. */
    change: (scope: ReviewScope, files: FileDiff[]) => {
      scopes[scope] = files;
    },
  };
}

/** A picture of a mug, as git's bytes in base64: small and dark, or large on a plain ground. */
function mug(width: number, height: number, ground: string, cup: string): string {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("This browser can't draw the example's picture");
  pen.fillStyle = ground;
  pen.fillRect(0, 0, width, height);
  pen.scale(height / 100, height / 100);
  pen.translate(((width / height) * 100) / 2, 50);
  pen.fillStyle = pen.strokeStyle = cup;
  pen.lineWidth = 6;
  pen.beginPath();
  pen.arc(22, 0, 13, 0, 2 * Math.PI);
  pen.stroke();
  pen.beginPath();
  pen.roundRect(-24, -26, 46, 54, [2, 2, 12, 12]);
  pen.fill();
  return canvas.toDataURL("image/png").replace("data:image/png;base64,", "");
}
/** A picture Claude took again, and its bytes before and after. */
export const pictures = (): Pick<BridgeData, "said" | "diffs" | "images"> => ({
  said: { [started.id]: [hello(FOLDER, "Take the mug's picture again, on a plain ground", 40_000, false)] },
  diffs: [
    {
      ...{ path: "public/images/mug.png", status: "modified", binary: true, added: 0, removed: 0, hunks: [] },
      ...{ blob: "mug-now", oldBlob: "mug-before" },
    },
  ],
  images: { "mug-before": mug(240, 160, "#4a4038", "#8c7a68"), "mug-now": mug(720, 480, "#f3ede4", "#c8553d") },
});

/** A long file with three changes: the diffs' example without some of the unchanged lines between them. */
export function longFile(): FileDiff[] {
  const [file] = allocator.pullDiffs ?? [];
  const all = file?.hunks[0]?.lines ?? [];
  const at = (line: number) => all.findIndex((l) => l.new === line);
  const parts = [all.slice(0, at(34)), all.slice(at(36), at(40)), all.slice(at(42))];
  const hunks = parts.map((lines) => ({
    ...{ oldStart: lines[0]?.old ?? 0, oldLines: lines.filter((l) => l.kind !== "add").length },
    ...{ newStart: lines[0]?.new ?? 0, newLines: lines.filter((l) => l.kind !== "del").length },
    ...{ section: "", lines },
  }));
  return file ? [{ ...file, hunks }] : [];
}
