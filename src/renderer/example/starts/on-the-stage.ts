// What the demonstrations of the group Answers on the stage start from.

import type { MoonVaneBridge } from "../../../shared/ipc.js";
import { SWITCH } from "../demo-data.js";
import { drawsDraft } from "../drafts-data.js";
import { libraryShelves } from "../library-data.js";
import {
  changed,
  EMPTY_CART,
  feeds,
  flow,
  header,
  late,
  onStage,
  QUESTIONS,
  refreshes,
  revised,
  SHELVES,
  shows,
  slow,
  status,
  surface,
  takesReply,
} from "../stage-data.js";
import type { Start } from "../start.js";
import { shopTemplates } from "../templates-data.js";

const SHOWN = "Most ship the same day. Wednesday was the slow one.";
const SHIPS = "How does an order ship, and which ones were late last week?";

/** The clipboard is outside the example, which can't reach it: it takes what is copied and does nothing. */
const takesCopies = () =>
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => undefined }, configurable: true });

const twoAnswers = (): Start => ({ data: onStage("How orders ship", SHIPS, SHOWN, flow(), late()) });

export const starts: Record<string, () => Start> = {
  "Claude is about to answer": () => ({
    data: onStage("How orders ship", SHIPS, null),
    happens: { "Claude shows a flow": () => shows(flow()), "Claude shows a chart": () => shows(late()) },
  }),
  "Claude asks where the switch goes": () => ({
    data: onStage("Dark mode switch", "Add a dark mode switch to Settings", null, surface(SWITCH)),
    happens: {
      "Claude gets it": () =>
        takesReply(
          (picks) => `I'm putting the switch ${picks[0] === "titlebar" ? "in the title bar" : "in Appearance"}.`,
        ),
    },
  }),
  "two headers": () => ({ data: onStage("The shop's header", "Sketch two headers for the shop", null, header()) }),
  "three questions": () => ({
    data: onStage(
      "Gift cards",
      "Plan gift cards, and ask me what you can't know",
      "The plan is ready but for three things only you can decide.",
      surface(QUESTIONS),
    ),
  }),
  "a sketch": () => ({ data: onStage("The empty cart", "Sketch what an empty cart says", null, surface(EMPTY_CART)) }),
  "a table and code": () => ({
    data: onStage(
      "A slow shop",
      "Why does the shop feel slow?",
      "The checkout asks for three things one after the other.",
      slow(),
    ),
  }),
  "a drawing": () => ({
    data: onStage(
      "The storeroom",
      "Draw where the coffee stands",
      "Here are the three shelves, and you can move the coffee.",
      surface(SHELVES),
    ),
  }),
  "a feed": () => ({
    data: onStage(
      "Refund emails",
      "Show me what isn't committed while you work",
      "It stays open beside us and follows the folder.",
      changed(),
    ),
    happens: {
      "a file changes": () => {
        feeds("changed", "/git/status", status("src/mail/layout.tsx"));
        feeds("changed", "/git/diffStat", { files: 3, added: 58, removed: 9 });
      },
      "MoonVane reads git": () => {
        refreshes("changed", "/git/status", status("src/mail/layout.tsx", "tests/refund.test.ts"));
        feeds("changed", "/git/diffStat", { files: 4, added: 96, removed: 9 });
      },
    },
  }),
  "a changed receipt": () => ({
    data: onStage(
      "The receipt",
      "Say the VAT on the receipt, and drop the last line",
      "The receipt says its VAT now, and the last line is gone.",
      revised(),
    ),
  }),
  "two answers": twoAnswers,
  "one answer, more to come": () => ({
    data: onStage("How orders ship", SHIPS, SHOWN, flow()),
    happens: { "Claude shows a chart": () => shows(late()) },
  }),
  "templates to use": () => {
    const two = twoAnswers();
    return { ...two, data: { ...two.data, templates: shopTemplates() } };
  },
  "an answer to keep": () => ({
    ...twoAnswers(),
    answers: (bridge: MoonVaneBridge) => {
      takesCopies();
      // As main names it: after the surface's title.
      bridge.saveTemplate = async () => ".moonvane/surfaces/late-orders-last-week.kdl";
    },
  }),
  "templates you kept": () => {
    const { data } = twoAnswers();
    return { data: { ...data, templates: libraryShelves(Date.now()) } };
  },
  "a template to make": () => {
    const { data } = twoAnswers();
    const { shelves, sources } = libraryShelves(Date.now());
    // The one that Claude draws isn't kept yet.
    const projects = shelves.projects.map((p) => ({
      ...p,
      templates: p.templates.filter((t) => t.file !== "late-orders-by-week.kdl"),
    }));
    return {
      data: { ...data, templates: { sources, shelves: { ...shelves, projects } } },
      happens: { "Claude draws the draft": drawsDraft },
    };
  },
};
