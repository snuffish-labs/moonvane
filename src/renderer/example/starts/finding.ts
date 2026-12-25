// What the demonstrations of the group Finding things and the keyboard start from.

import { extractSurfaceSummary } from "@moonvane/dsl";
import type { SessionInfo } from "../../../main/sessions/sessions.js";
import { reopenMessage } from "../../surface/reopen-message.js";
import type { BridgeData } from "../bridge.js";
import { hello, openSwitch, start, started, waiting } from "../demo-data.js";
import { historyPast, pastDecisions } from "../history-data.js";
import { answerSettings } from "../settings-answers.js";
import { list, type Start, say } from "../start.js";

const two: BridgeData = { ...start, waiting };

/** A conversation as it is once a session has connected: what you wrote and what Claude answered, in turn. */
const talk = (cwd: string, tokens: number, busy: boolean, ...texts: string[]) => ({
  ...hello(cwd, texts[0] ?? "", tokens, busy),
  messages: texts.map((content, i) => ({
    id: `m${i}`,
    role: i % 2 === 0 ? "user" : "assistant",
    parts: [{ type: "text", content }],
  })),
});

const webhooks = talk(
  "/Users/me/Projects/shop-api",
  210_000,
  false,
  "Why do some webhooks never arrive?",
  "A webhook is sent once. When the other side is down for a moment, nothing sends that webhook again.",
  "How would you fix it?",
  "I would keep each failed webhook in a queue and try it again, further and further apart.\n\n- A webhook that fails goes in the queue with its order.\n- A worker takes each one that is due.\n- After a day the webhook is given up, and support sees it in the log.",
);

const screenshots = [
  "Take the docs screenshots again for the new theme.",
  "Every picture in docs/images is new. Two pages had no picture yet, so I added them.",
  "Use the dark theme for the two new ones too.",
  "Done. All of them are dark now, and the pages build.",
];

/** History with six past sessions and what they decided, where one is found by its words and can be gone on with. */
const past: BridgeData = {
  ...two,
  past: historyPast.map((s) => (s.title === "Account header v1–v2" ? { ...s, decisions: 2 } : s)),
  decisions: JSON.stringify(pastDecisions),
};

/** A past conversation as History shows it: what it began with, and its last messages. */
const spoken = (first: string, ...recent: string[]) => ({
  first,
  recent: recent.map((text, i) => ({ role: i % 2 === 0 ? ("assistant" as const) : ("user" as const), text })),
});
/** By the place of their session in `historyPast`. */
const PREVIEWS = [
  spoken(screenshots[0] ?? "", ...screenshots.slice(1)),
  spoken(
    "Give tmux the same colours as my editor.",
    "tmux.conf has the colours now. Press the prefix and then r to load it.",
  ),
  spoken(
    "Can Electron keep the pins on a page in place?",
    "Yes: in the spike, the pins follow the scroll, also when the window is resized.",
  ),
  spoken("Draw me two ways for the account menu.", "The picture stands at the right now, and the tests pass."),
  spoken("I want to pick the hotkey myself.", "Settings has a row for it, and it says when another app holds the key."),
  spoken("Let me go on in a terminal.", "The menu copies the command for it."),
];

const again: SessionInfo = {
  id: "5",
  title: "Docs screenshots",
  cwd: "/Users/me/Projects/visual-companion",
  state: "running",
  startedAt: Date.now(),
};
const goOn = async (id: string) => {
  list([...start.sessions, { ...again, id }]);
  return id;
};

const [retries] = pastDecisions;
if (!retries) throw new Error("History has no decision to show again");
/** The surface of the first decision, as Claude opens it again. */
const openAgain = {
  ...openSwitch,
  value: {
    ...openSwitch.value,
    id: retries.id,
    surface: retries.surface,
    summary: extractSurfaceSummary(retries.surface),
  },
};
const showAgain = "/Users/me/work/shop-web";

export const starts: Record<string, () => Start> = {
  "your settings": () => ({ data: two, answers: (bridge) => answerSettings(bridge) }),
  "a long answer": () => ({ data: { ...two, said: { ...start.said, "2": [webhooks] } } }),
  "at work": () => ({
    data: {
      ...two,
      said: {
        ...start.said,
        "3": [
          talk(
            "/Users/me/Projects/docs-site",
            64_000,
            false,
            "Take the docs screenshots again",
            ...screenshots.slice(1),
          ),
        ],
      },
    },
  }),
  "past sessions": () => ({
    data: {
      ...past,
      said: {
        ...start.said,
        "5": [talk(again.cwd, 88_000, false, ...screenshots)],
      },
    },
    answers: (bridge) => {
      bridge.history.preview = async (id) => PREVIEWS[historyPast.findIndex((s) => s.sessionId === id)] ?? spoken("");
      bridge.history.search = async (query) =>
        "in the spike, the pins follow the scroll".includes(query.toLowerCase())
          ? [
              {
                sessionId: historyPast[2]?.sessionId ?? "",
                snippet: "…in the spike, the pins follow the scroll, also when the window is…",
              },
            ]
          : [];
      bridge.history.reopen = () => goOn("5");
      bridge.history.continueFrom = () => goOn("5");
    },
  }),
  "past decisions": () => ({
    data: {
      ...past,
      starts: { ...started, cwd: showAgain, title: "Show a surface again" },
      said: { ...start.said, [started.id]: [hello(showAgain, reopenMessage(retries.surface, retries.data), 21_000)] },
    },
    // The clipboard is outside the window. This one keeps what it gets to itself.
    answers: () =>
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async () => undefined },
        configurable: true,
      }),
    happens: {
      "Claude shows it": () => say(started.id, { type: "agui", chunk: { ...openAgain, timestamp: Date.now() } }),
    },
  }),
};
