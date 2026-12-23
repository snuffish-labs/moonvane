import type { InboxPull, ViewedFile } from "@moonvane/azure-devops/protocol";
import { useEffect, useState } from "react";
import { bridge } from "../bridge.js";
import type { Viewed } from "../review/ReviewView.js";

const NONE: Viewed = new Map();

/**
 * The files you marked viewed in a pull request (plan PL8), which main keeps in the profile, and `mark` to change some.
 * `onError` gets why they couldn't be read or kept; a mark still shows while the review is open.
 */
export function useViewed(
  { organization, repositoryId, id }: Pick<InboxPull, "organization" | "repositoryId" | "id">,
  onError: (message: string) => void,
) {
  // With whose marks they are: the review can move to another pull request, which must not start with these.
  const pull = `${organization}/${repositoryId}/${id}`;
  const [marks, setMarks] = useState({ pull, viewed: NONE });
  const viewed = marks.pull === pull ? marks.viewed : NONE;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per pull request; `onError` only says why not.
  useEffect(() => {
    let current = true;
    bridge()
      ?.pulls.viewed({ organization, repositoryId, id })
      .then(
        // What you marked before the answer came stays.
        (files) =>
          current &&
          setMarks((now) => {
            const made = now.pull === pull ? now.viewed : NONE;
            return { pull, viewed: new Map([...files.map((f) => [f.path, f.blob] as const), ...made]) };
          }),
        (err: unknown) => current && onError(`Couldn't read which files you viewed: ${messageOf(err)}`),
      );
    return () => {
      current = false;
    };
  }, [organization, repositoryId, id]);
  const mark = (files: readonly ViewedFile[], on: boolean) => {
    const next = new Map(viewed);
    for (const { path, blob } of files) {
      if (on) next.set(path, blob);
      else next.delete(path);
      bridge()
        ?.pulls.markViewed({ organization, repositoryId, id }, { path, blob }, on)
        .catch((err: unknown) => onError(`Couldn't keep which files you viewed: ${messageOf(err)}`));
    }
    setMarks({ pull, viewed: next });
  };
  return { viewed, mark };
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
