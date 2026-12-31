// The Reviews panel in a session's Review (plan RV6b): the review skills of its folder on what the session changed, and the
// run you follow. A run is another session in the same folder, as one started from the chat is.

import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { OwnReview } from "../../shared/findings.js";
import type { ReviewSkills } from "../../shared/review-skills.js";
import { bridge } from "../bridge.js";
import { useNow } from "../chat/agents.js";
import { errorText } from "../error-text.js";
import { isMac } from "../keys.js";
import { ReviewsButton, SkillsBeside } from "../pulls/ReviewsPanel.js";
import { useRunsOn } from "../pulls/runs.js";
import { type Found, foundWords, useSkillsPanel } from "../pulls/use-reviews-panel.js";
import type { PanelAt, PanelParts } from "../review/ReviewView.js";
import type { SessionClient } from "../session/session-client.js";
import { hasRead, type Work, workOf } from "../session/work.js";

type Reviewed = { sessionId: string; link: string; reviews: readonly OwnReview[] | undefined; claude: SessionClient };

/** What a skill found, against what Claude changed since. */
function foundBy(r: OwnReview, work: Work, now: number): Found {
  const isNewest = hasRead(r, work);
  const says = r.over ? "You have gone through what it found" : foundWords(r.findings.length, now - r.at);
  return {
    ...{ by: r.by, count: r.over ? 0 : r.findings.length, isNewest },
    says: isNewest ? says : `${says}, before Claude's last change`,
  };
}

/** The skills, read anew each time the panel opens; null until then. */
function useOwnSkills(sessionId: string, isOpen: boolean) {
  const [read, setRead] = useState<{ skills: ReviewSkills } | { error: string } | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    let isCurrent = true;
    bridge()
      .review.skills(sessionId)
      .then(
        (skills) => isCurrent && setRead({ skills: { folder: null, skills } }),
        (err: unknown) => isCurrent && setRead({ error: `Couldn't read your review skills: ${errorText(err)}` }),
      );
    return () => {
      isCurrent = false;
    };
  }, [sessionId, isOpen]);
  return read;
}

export function useOwnReviewsPanel(of: Reviewed): ((at: PanelAt) => PanelParts) | undefined {
  const { sessionId, link, reviews = [], claude } = of;
  const open = useState(false);
  const { runs, calls } = useRunsOn((skill) => skill.of === link);
  // Without a review it says nothing of the time.
  const now = useNow(open[0] || runs.length > 0 || reviews.length > 0);
  const read = useOwnSkills(sessionId, open[0]);
  const { messages } = claude.getSnapshot();
  const work = useMemo(() => workOf(messages), [messages]);
  // Main has it read what changed until now, so another review is another run.
  const start = (name: string) => bridge().review.startSkill(sessionId, name);
  const panelAt = useSkillsPanel({
    ...{ open, left: null, runs, read, start },
    toSession: calls && calls.open,
    found: reviews.map((r) => foundBy(r, work, now)),
    again: (run) => start(run.skill),
  });
  if (!calls) return undefined;
  const isNone = read !== null && "skills" in read && read.skills.skills.length === 0;
  return ({ zen, isCramped, files, seeFindings, goTo, refocus }) => {
    const panel = panelAt({
      ...{ zen, isCramped },
      seeFindings: () => {
        seeFindings();
        panel.makeWay();
      },
    });
    return {
      button: <ReviewsButton panel={panel} now={now} />,
      onKey: (e) => {
        if (!panel.isKey(e, isMac())) return false;
        e.preventDefault();
        panel.toggle();
        return true;
      },
      beside: (children: ReactNode) => (
        <SkillsBeside
          {...{ panel, now, children }}
          on={{
            label: "Reviews of these changes",
            from: "this repository",
            none: isNone
              ? 'Neither this repository nor your own skills have one that reviews. One in .claude/skills with "review" in its name shows here.'
              : null,
            note: "Runs as a session of its own in the same folder.",
          }}
          onClosed={refocus}
          onGo={goTo}
          shortcut="session.message"
          changed={files}
        />
      ),
    };
  };
}
