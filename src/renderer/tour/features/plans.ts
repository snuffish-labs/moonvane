import type { FeatureGroup } from "./feature.js";

export const PLANS: FeatureGroup = {
  name: "Plans, phases and handoffs",
  starts: async () => (await import("../../example/starts/plans.js")).starts,
  features: [
    {
      id: "run-as-phases",
      name: "Run a plan as phases",
      does: "Each phase of a plan file gets a session of its own, so every one starts with room to think.",
      wayIn: "Where it runs on New session, then Run as phases (P); or Run as phases… in the session menu.",
      needs: "A plan file, or New plan to make one.",
      place: "home",
      demonstration: {
        from: "a folder with plans",
        steps: [
          {
            says: "New session can run a plan instead of a message. Where it runs says how.",
            does: [{ press: "{window.newSession}" }, { click: "Where it runs" }],
            shows: "one session per phase of a plan",
          },
          {
            says: "Run as phases (P) lists the folder's plans, each with the phase that is next.",
            does: [{ press: "P" }],
            shows: "Move to Node 26",
          },
          {
            says: "1 picks the first. Its next phase starts in a session of its own, with its place in the plan over the chat.",
            does: [{ press: "1" }],
            shows: "Phase 3/5 · Order emails",
          },
          {
            says: "Claude starts with only the plan to read, so it has all its room for this phase.",
            does: [{ happens: "Claude begins" }],
            shows: "First I look at how the order email gets its lines.",
          },
        ],
      },
    },
    {
      id: "new-plan",
      name: "New plan",
      does: "Claude splits your goal into phases. You edit them, ask for changes, or write the plan yourself.",
      wayIn: "New plan (N), in Run as phases.",
      keys: "⌘↵ drafts · ⌥↵ adds a phase · {plan.save} saves",
      shortcuts: [
        "Session: Add a phase, in the New plan sheet",
        "Session: Move the phase, in the New plan sheet",
        "Session: Save the plan, in the New plan sheet",
        "Session: Draft the plan or start phase 1, in the New plan sheet",
      ],
      place: "home",
      demonstration: {
        from: "a goal for a plan",
        steps: [
          {
            says: "With your goal written on New session, New plan (N) is in Run as phases (P).",
            does: [
              { press: "{window.newSession}" },
              {
                write:
                  "Rewrite the checkout as one page, with payments in a service of their own that survives retries",
              },
              { click: "Where it runs" },
              { press: "P N" },
            ],
            shows: "What should be done at the end?",
          },
          {
            says: "⌘↵ has Claude split the goal into phases, one session each. You can edit all of it.",
            does: [{ press: "⌘↵" }],
            shows: "4 phases · 10 steps",
          },
          {
            says: "Or say what to change. Claude changes only that, and you can undo it.",
            does: [
              { click: "Ask Claude to change it" },
              { write: "Split phase 2, the retries are a job of their own" },
              { press: "↵" },
            ],
            shows: "Claude split phase 2 into two and kept the rest.",
          },
          {
            says: "⌥↵ adds a phase of your own.",
            does: [{ press: "⌥↵" }, { write: "Tell support what changed" }],
            shows: "6 phases",
          },
          {
            says: "{plan.save} saves the plan as a file in the folder. Nothing runs until you start phase 1.",
            does: [{ press: "{plan.save}" }],
            shows: "Saved the plan to docs/plans/checkout-rewrite.md",
          },
        ],
      },
    },
    {
      id: "plan-strip",
      name: "Plan strip and Plan pane",
      does: "Shows which phase the session is on and how the others went, with their tokens.",
      wayIn: "The top of a plan's session; click the strip for the pane.",
      needs: "A plan run as phases.",
      place: "session",
      demonstration: {
        from: "phase 3 under way",
        steps: [
          {
            says: "The strip over the chat says which phase this session is on.",
            does: [],
            shows: "Phase 3/5 · Checkout UI",
          },
          {
            says: "The pane beside the chat lists every phase, with the tokens each one took.",
            does: [],
            shows: "Done · 612k tokens",
          },
          {
            says: "Click the strip to put the pane away. Claude finishes the phase and ticks it in the plan.",
            does: [{ click: "Checkout rewrite", in: "Plan" }, { happens: "Claude ticks phase 3" }],
            shows: "The checkout UI has its tests, and phase 3 is ticked.",
          },
          {
            says: "Click it again and the pane is back, with the phase done.",
            does: [{ click: "Checkout rewrite", in: "Plan" }],
            shows: "3 of 5 done",
          },
        ],
      },
    },
    {
      id: "phase-done",
      name: "Phase done",
      does: "Checks the plan's boxes, the tests, what isn't committed and the pull request before the next phase starts.",
      wayIn: "A card over the message box when a phase is done.",
      needs: "A plan run as phases.",
      place: "session",
      demonstration: {
        from: "phase 2 about to end",
        steps: [
          { says: "Claude is on phase 2 of a plan.", does: [], shows: "Phase 2/5 · Payment service" },
          {
            says: "When it says the phase is done, a card comes over the message box.",
            does: [{ happens: "Phase 2 ends" }],
            shows: "Phase 2 · Payment service is done",
          },
          {
            says: "Its lines are MoonVane's own checks: the plan's boxes, the last test run, git and the pull request.",
            does: [],
            shows: "Tests passed 1m ago · 212",
          },
          {
            says: "Write the handoff has Claude write what the next phase needs. You can also keep going here.",
            does: [{ click: "Write the handoff" }],
            shows: "MoonVane checks and adds",
          },
        ],
      },
    },
    {
      id: "hand-off",
      name: "Hand off",
      does: "Claude writes what the next session needs to know. You edit it, and a fresh session starts from it.",
      wayIn: "Hand off in the session menu, or in the right-click menu of its row.",
      keys: "{session.handoff} · {handoff.save} saves · ⌘↵ starts",
      shortcuts: [
        "Session: Hand off to a new session",
        "Session: Save the handoff, in the handoff sheet",
        "Session: Start the next session, in the handoff sheet",
      ],
      place: "session",
      demonstration: {
        from: "phase 2 is done",
        steps: [
          {
            says: "{session.handoff} has Claude write a handoff from a copy of this session.",
            does: [{ press: "{session.handoff}" }],
            shows: "Hand off to a new session",
          },
          {
            says: "Every part can be edited. {handoff.save} saves what you changed, for later.",
            does: [
              { click: "Next steps" },
              {
                write:
                  "Cart summary component\nPayment step on PaymentGateway.confirm()\nA test with the keyboard only",
              },
              { press: "{handoff.save}" },
            ],
            shows: "Saved the handoff to docs/handoffs/checkout-rewrite/2-to-3.md",
          },
          {
            says: "Or go on at once: {session.handoff}, then ⌘↵ starts a fresh session that reads the handoff first.",
            does: [{ press: "{session.handoff}" }, { click: "Next steps" }, { press: "⌘↵" }],
            shows: "Started from the phase 2 handoff",
          },
          {
            says: "Its first message has Claude read the handoff and the files it names.",
            does: [{ happens: "Claude reads the handoff" }],
            shows: "I start with the cart summary.",
          },
        ],
      },
    },
    {
      id: "end-of-a-phase",
      name: "The next phase by itself",
      does: "When a phase is done the next one starts on its own, asks you first, or waits.",
      wayIn: "Settings › Sessions › At the end of a phase.",
      settings: ["phaseEnd"],
      place: "settings:sessions",
      demonstration: {
        from: "phase 2 about to end, with your settings",
        steps: [
          {
            says: "Settings › Sessions says what happens at the end of a phase. From the start, the next one starts on its own.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Sessions", in: "Settings sections" },
            ],
            shows: { picked: "Start the next on its own" },
          },
          {
            says: "Back in the plan's session, Claude finishes phase 2.",
            does: [{ press: "Esc" }, { happens: "Phase 2 ends" }],
            shows: "Phase 2 · Payment service is done",
          },
          {
            says: "Once the handoff is written, phase 3 starts by itself. Stop ends it, and Edit lets you change the handoff first.",
            does: [{ happens: "The next phase starts" }],
            shows: "Started from the phase 2 handoff",
          },
          {
            says: "Claude goes on from the handoff, with nothing for you to do.",
            does: [{ happens: "Claude reads the handoff" }],
            shows: "I start with the cart summary.",
          },
          {
            says: "With Ask, the handoff opens and waits for you to start. With Off, only the card shows.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }, { click: "Ask", in: "At the end of a phase" }],
            shows: { picked: "Ask" },
          },
        ],
      },
    },
    {
      id: "suggest-a-handoff",
      name: "A handoff when context fills",
      does: "The meter turns and a handoff is suggested once a plan's session is as full as you say here.",
      wayIn: "Settings › Sessions › Suggest a handoff at.",
      settings: ["handoffAt"],
      place: "settings:sessions",
      demonstration: {
        from: "a session filling up",
        steps: [
          {
            says: "A plan's session shows how full its context is. This one is past 60%, so the meter has turned.",
            does: [],
            shows: "612k · 61%",
          },
          {
            says: "Settings › Sessions says from where a handoff is suggested. This plan can wait until 70%.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Sessions", in: "Settings sections" },
              { click: "70%", in: "Suggest a handoff at" },
            ],
            shows: { picked: "70%" },
          },
          { says: "Back in the session, the meter is calm again.", does: [{ press: "Esc" }], shows: "612k · 61%" },
        ],
      },
    },
    {
      id: "ask-an-earlier-phase",
      name: "Ask an earlier phase",
      does: "Put one question to an earlier phase's session. Its answer goes to the session you are in.",
      wayIn: "Ask phase, on a handoff in History › Plans or opened from its session.",
      needs: "A handoff.",
      place: "history:plans",
      demonstration: {
        from: "a plan in History, with an answer",
        steps: [
          {
            says: "In History ({window.history}), Plans has every handoff. This one is from phase 2.",
            does: [{ press: "{window.history}" }, { click: "Plans" }, { click: "Handoff 2 → 3" }],
            shows: "Next: phase 3",
          },
          {
            says: "Ask phase 2 opens a line for your question.",
            does: [{ click: "Ask phase 2" }],
            shows: "Ask phase 2's session",
          },
          {
            says: "A copy of phase 2's session answers, so the session itself stays as it was.",
            does: [{ write: "Which error kinds can confirm() throw?" }, { press: "↵" }],
            shows: "Only network is retried.",
          },
          {
            says: "Add to this chat gives the question and its answer to phase 3's session.",
            does: [{ click: "Add to this chat" }, { happens: "Claude takes the answer" }],
            shows: "I asked phase 2's session: Which error kinds can confirm() throw?",
          },
        ],
      },
    },
    {
      id: "start-again-from-a-handoff",
      name: "Start again from a handoff",
      does: "A fresh session starts from the same handoff, and the plan's own phases stay as they were.",
      wayIn: "A handoff in History › Plans.",
      keys: "⌘↵",
      needs: "A handoff.",
      place: "history:plans",
      demonstration: {
        from: "a plan in History",
        steps: [
          {
            says: "Phase 3 went another way than you wanted. Its handoff is still in History ({window.history}), under Plans.",
            does: [{ press: "{window.history}" }, { click: "Plans" }, { click: "Handoff 2 → 3" }],
            shows: "Next: phase 3",
          },
          {
            says: "Start again from this handoff (⌘↵ on its row) starts a fresh session. The one phase 3 ran in stays as it was.",
            does: [{ click: "Start again from this handoff" }],
            shows: "Started from the phase 2 handoff",
          },
          {
            says: "Its first message has Claude read the handoff and the files it names.",
            does: [{ happens: "Claude reads the handoff" }],
            shows: "I start with the cart summary.",
          },
        ],
      },
    },
    {
      id: "plans-in-history",
      name: "Plans in History",
      does: "Every plan with its phases, its handoffs and the tokens each took.",
      wayIn: "Plans, over the list in History.",
      needs: "A plan that ran.",
      place: "history:plans",
      demonstration: {
        from: "a plan in History",
        steps: [
          {
            says: "{window.history} opens History, where Plans shows each plan that ran.",
            does: [{ press: "{window.history}" }, { click: "Plans" }],
            shows: "3 of 5 phases · 944k tokens",
          },
          { says: "The bars compare how many tokens each phase took.", does: [], shows: "Tokens by phase" },
          {
            says: "Between two phases is the handoff that joined them. Click it to read it.",
            does: [{ click: "Handoff 2 → 3" }],
            shows: "Next: phase 3",
          },
          {
            says: "Open phase 3 goes to the session that started from it.",
            does: [{ click: "Open phase 3" }],
            shows: "Phase 3/5 · Checkout UI",
          },
        ],
      },
    },
  ],
};
