// Review changes on a surface's mockups: which `source` files the session has changed, and the way to their diff.

import { type DslNode, splitPathLine } from "@moonvane/dsl";
import { useEffect, useMemo, useState } from "react";
import type { ChangedFile } from "../../main/sessions/review.js";
import { bridge } from "../bridge.js";
import type { SourceReview } from "../surface/source-review-context.js";

const hasSource = (node: DslNode): boolean => node.props.source !== undefined || node.children.some(hasSource);

/** The path in Review of the changed file a `source` names, relative to `cwd` or absolute; null when it isn't changed. */
export function changedPathOf(source: string, cwd: string, changed: readonly ChangedFile[]): string | null {
  const { path } = splitPathLine(source);
  const full = path.startsWith("/") ? path : `${cwd}/${path.replace(/^(?:\.\/)+/, "")}`;
  return changed.find((c) => c.file === full)?.path ?? null;
}

const NONE: readonly ChangedFile[] = [];

/**
 * Finds each source's way to its diff in Review. The session's changes are read only while a surface in the chat or
 * the stage links a source, an answered one too: when such a surface opens or closes, and when a turn starts or ends.
 */
export function useSourceReview(
  sessionId: string,
  surfaces: readonly { id: string; surface: DslNode }[],
  session: { cwd: string | undefined; busy: boolean },
  onReview: (path: string) => void,
): SourceReview {
  const { cwd, busy } = session;
  const linked = surfaces
    .filter((item) => hasSource(item.surface))
    .map((item) => item.id)
    .join("\n");
  const [changed, setChanged] = useState(NONE);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `busy` is read only to read the changes again after a turn.
  useEffect(() => {
    if (linked === "") return;
    let current = true;
    bridge()
      .review.changed(sessionId)
      .then(
        (files) => current && setChanged(files),
        // Nobody asked for this read, and without it there is only no shortcut: Review itself shows why it can't read.
        () => current && setChanged(NONE),
      );
    return () => {
      current = false;
    };
  }, [sessionId, linked, busy]);

  return useMemo(
    () => (source) => {
      const path = cwd === undefined ? null : changedPathOf(source, cwd, changed);
      return path === null ? null : () => onReview(path);
    },
    [cwd, changed, onReview],
  );
}
