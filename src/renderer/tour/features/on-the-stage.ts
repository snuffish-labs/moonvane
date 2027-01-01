import type { FeatureGroup } from "./feature.js";

export const ON_THE_STAGE: FeatureGroup = {
  name: "Answers on the stage",
  starts: async () => (await import("../../example/starts/on-the-stage.js")).starts,
  features: [
    {
      id: "surfaces",
      name: "Surfaces",
      does: "Claude shows what can be shown, such as a list, a comparison, a flow or numbers, beside the conversation.",
      wayIn: "Claude opens them. Earlier ones stay in tabs.",
      place: "session",
      demonstration: {
        from: "Claude is about to answer",
        steps: [
          {
            says: "You asked Claude two things about orders. It is working on the answer.",
            does: [{ press: "⌘1" }],
            shows: "How does an order ship",
          },
          {
            says: "Claude shows the first beside the conversation, as a flow.",
            does: [{ happens: "Claude shows a flow" }],
            shows: "Ordered from the maker",
          },
          {
            says: "Its next answer comes forward as a chart. The flow stays in a tab.",
            does: [{ happens: "Claude shows a chart" }],
            shows: "Wednesday stands out",
          },
          {
            says: "Click a tab to go back to an earlier one.",
            does: [{ click: "How an order ships", in: "Open surfaces" }],
            shows: { picked: "How an order ships" },
          },
        ],
      },
    },
    {
      id: "pick-an-option",
      name: "Pick an option",
      does: "Pick one, or take the one Claude recommends, and send it. Nothing is picked for you.",
      wayIn: "On a surface that asks you to choose.",
      keys: "1–9 · {question.recommended} · ⌘↵ sends",
      shortcuts: ["Surface: Pick option 1–9", "Surface: Accept recommended option", "Surface: Send surface reply"],
      commands: ["surface-accept"],
      line: ["surface-accept"],
      place: "session",
      demonstration: {
        from: "Claude asks where the switch goes",
        steps: [
          {
            says: "Claude asks where a switch goes, and says which it would take. Nothing is picked.",
            does: [{ press: "⌘1" }],
            shows: "Claude recommends In Appearance",
          },
          {
            says: "Click an option to pick it.",
            does: [{ click: "In Appearance" }],
            shows: { picked: "In Appearance" },
          },
          {
            says: "In the surface, a number picks too. 2 takes the second one.",
            does: [{ press: "2" }],
            shows: { picked: "In the title bar" },
          },
          {
            says: "⌘↵ sends it. The surface closes, and Claude goes on with your pick.",
            does: [{ press: "⌘↵" }, { happens: "Claude gets it" }],
            shows: "putting the switch in the title bar",
          },
        ],
      },
    },
    {
      id: "mix-and-score",
      name: "Mix and score options",
      does: "Take parts of several options, or score each on what matters to you.",
      wayIn: "On a surface that offers it.",
      place: "session",
      demonstration: {
        from: "two headers",
        steps: [
          {
            says: "Claude sketched two headers. Each has a menu and a search.",
            does: [{ press: "⌘1" }],
            shows: "Mix parts",
          },
          {
            says: "Take the menu from the second one.",
            does: [{ click: "Option for menu" }, { write: "One row" }, { click: "Show combined" }],
            shows: "Combined preview",
          },
          {
            says: "Score them on what matters to you. Claude's own score stays beside yours.",
            does: [{ click: "Score Two rows on Calm" }, { write: "4" }],
            shows: "was 2",
          },
        ],
      },
    },
    {
      id: "open-questions",
      name: "Open questions",
      does: "Each question on a surface takes its own answer: Answer, Do that, or Say something else.",
      wayIn: "On a surface with questions.",
      place: "session",
      demonstration: {
        from: "three questions",
        steps: [
          {
            says: "Claude has three questions, each with a place for its answer.",
            does: [{ press: "⌘1" }],
            shows: "3 questions for you",
          },
          {
            says: "Do that takes Claude's own suggestion.",
            does: [{ click: "Do that: Can someone pay" }],
            shows: "2 questions for you",
          },
          {
            says: "Say something else opens a field for your words.",
            does: [{ click: "Say something else: How long" }, { write: "Three years" }, { press: "↵" }],
            shows: "1 question for you",
          },
        ],
      },
    },
    {
      id: "comment-on-a-surface",
      name: "Comment on a surface",
      does: "Point at a part to write a comment on it, pin it or change its words. All of it goes with your reply.",
      wayIn: "Comment, in the surface's toolbar.",
      commands: ["surface-comment"],
      line: ["surface-comment"],
      place: "session",
      demonstration: {
        from: "a sketch",
        steps: [
          {
            says: "Claude sketched what an empty cart says.",
            does: [{ press: "⌘1" }],
            shows: "Coffee you looked at is still here.",
          },
          {
            says: "Comment puts a + on every part. Press one and write.",
            does: [
              { click: "Comment" },
              { click: "Comment on line" },
              { click: "Comment note for line" },
              { write: "Show three of them here" },
            ],
            shows: "Comment (1)",
          },
          {
            says: "Click the sketch itself to put a pin on that spot.",
            does: [{ click: "Drop a pin on cart" }, { write: "Too much air here" }, { press: "↵" }],
            shows: "Comment (2)",
          },
        ],
      },
    },
    {
      id: "tables-charts-code",
      name: "Tables, charts and code",
      does: "Sort and filter a table, read a chart or a diagram, open a folder tree, and comment on a line of code.",
      wayIn: "On a surface that has one.",
      place: "session",
      demonstration: {
        from: "a table and code",
        steps: [
          {
            says: "Claude shows how long each page takes, and the code behind the slowest.",
            does: [{ press: "⌘1" }],
            shows: "load ms",
          },
          {
            says: "Click a column to sort by it. Here the page with the fewest visits comes first.",
            does: [{ click: "visits" }],
            shows: "310Cart",
          },
          {
            says: "Write in the filter to keep only some rows.",
            does: [{ click: "Filter pages" }, { write: "coffee" }],
            shows: "visitsCoffee list",
          },
          {
            says: "Press Comment, then a line's number, to write about that line.",
            does: [
              { click: "Comment" },
              { click: "Comment on line 3" },
              { click: "Comment note for cause:3" },
              { write: "Ask for both at once" },
            ],
            shows: "@cause:3",
          },
        ],
      },
    },
    {
      id: "drawings",
      name: "Drawings",
      does: "Claude draws what you ask about, still or moving, with buttons to try.",
      wayIn: "Ask for a drawing in your own words.",
      place: "session",
      demonstration: {
        from: "a drawing",
        steps: [
          {
            says: "You asked for a drawing of the storeroom, and Claude drew it.",
            does: [{ press: "⌘1" }],
            shows: "The coffee is on shelf 11",
          },
          {
            says: "This one has buttons. Press a shelf, and the crate moves there.",
            does: [{ click: "Shelf 13" }],
            shows: "The coffee is on shelf 13",
          },
        ],
      },
    },
    {
      id: "drawings-with-code",
      name: "Drawings with code",
      does: "A small page that computes, such as a simulation with sliders. It is sealed off from the network and your files.",
      wayIn: "Settings › Sessions › Drawings with code, then ask for one in a new session.",
      needs: "Drawings with code on. It is off at first.",
      settings: ["codeDrawings"],
      place: "settings:sessions",
      noDemonstration: "Such a drawing runs in a sealed frame of its own, and the example isn't allowed to hold one.",
    },
    {
      id: "live-feeds",
      name: "Live feeds",
      does: "A surface can follow git, a diff's totals, a pull request's checks or background tasks as they change.",
      wayIn: "On a surface with a feed; Refresh reads it at once.",
      place: "session",
      demonstration: {
        from: "a feed",
        steps: [
          {
            says: "This surface follows git in the session's folder. Two files are changed.",
            does: [{ press: "⌘1" }],
            shows: "src/mail/reasons.ts",
          },
          {
            says: "Claude changes one more, and the surface shows it by itself.",
            does: [{ happens: "a file changes" }],
            shows: "src/mail/layout.tsx",
          },
          {
            says: "Refresh reads it at once.",
            does: [{ click: "Refresh" }, { happens: "MoonVane reads git" }],
            shows: "tests/refund.test.ts",
          },
        ],
      },
    },
    {
      id: "earlier-version",
      name: "Beside its earlier version",
      does: "See a surface as it was, as it is, or what changed between the two.",
      wayIn: "Previous, Current and Diff in the surface's toolbar.",
      needs: "A surface Claude has changed.",
      commands: ["surface-diff"],
      line: ["surface-diff"],
      place: "session",
      demonstration: {
        from: "a changed receipt",
        steps: [
          {
            says: "Claude changed the receipt as you asked. This is how it is now.",
            does: [{ press: "⌘1" }],
            shows: "Of which VAT, 12%",
          },
          { says: "Previous shows it as it was.", does: [{ click: "Previous" }], shows: "Thank you and welcome back!" },
          {
            says: "Diff marks what is new and what changed, and names what is gone.",
            does: [{ click: "Diff" }],
            shows: "Removed: @thanks",
          },
        ],
      },
    },
    {
      id: "pin-a-surface",
      name: "Pin a surface as a pane",
      does: "A pinned surface stays in sight while others come and go on the stage.",
      wayIn: "Pin in the stage's header.",
      commands: ["surface-pin", "surface-unpin"],
      line: ["surface-pin", "surface-unpin"],
      place: "session",
      demonstration: {
        from: "one answer, more to come",
        steps: [
          {
            says: "Claude showed how an order ships, and you want it in sight from now on.",
            does: [{ press: "⌘1" }],
            shows: "Ordered from the maker",
          },
          {
            says: "Press the pin in its header. Claude's next surface comes in above it, and it stays.",
            does: [{ click: "Pin" }, { happens: "Claude shows a chart" }],
            shows: "Pinned · How an order ships",
          },
        ],
      },
    },
    {
      id: "show-or-hide-the-stage",
      name: "Show or hide the stage",
      does: "Give the conversation the whole width, bring the stage back, or go to the next surface.",
      wayIn: "Hide stage and Show stage; “surface” in {window.palette}.",
      commands: ["surface-stage", "surface-next"],
      line: ["stage", "surface-next"],
      place: "session",
      demonstration: {
        from: "two answers",
        steps: [
          { says: "The stage stands beside the conversation.", does: [{ press: "⌘1" }], shows: "Wednesday stands out" },
          {
            says: "Hide stage gives the conversation the whole width.",
            does: [{ click: "Hide stage" }],
            shows: "Show stage",
          },
          { says: "Show stage brings it back.", does: [{ click: "Show stage" }], shows: "Wednesday stands out" },
          {
            says: "In {window.palette}, “next open surface” goes to the other one.",
            does: [{ press: "{window.palette}" }, { write: "next open surface" }, { press: "↵" }],
            shows: { picked: "How an order ships" },
          },
        ],
      },
    },
    {
      id: "save-as-template",
      name: "Save as template",
      does: "Keeps a surface under a name, with when to use it, for this project or for every one of yours.",
      wayIn: "Save as template, under the surface. ↵ saves from its sheet.",
      place: "session",
      demonstration: {
        from: "an answer to keep",
        steps: [
          {
            says: "You like how Claude shows late orders, and want it like that again.",
            does: [{ press: "⌘1" }],
            shows: "Save as template",
          },
          {
            says: "Save as template asks what to call it, when Claude should use it, and where to keep it.",
            does: [{ click: "Save as template" }],
            shows: "Keep it in",
          },
          {
            says: "↵ saves it, and it says where. In this example no file is written.",
            does: [{ press: "↵" }],
            shows: "Saved as .moonvane/surfaces/late-orders-last-week.kdl",
          },
        ],
      },
    },
    {
      id: "library",
      name: "Library",
      does: "Every surface template you kept, on its shelf: a project's own, or yours in every project. Look through them as a list or as pictures, rename, copy, move or delete one, and say whether Claude is told of it. Macros and Tokens show what a project's kit has beside them.",
      wayIn:
        "Library, in the sidebar. Whole Library on the stage's Templates tab, All in the Library under New session's message box and Open the Library in Settings › Surfaces go there too.",
      keys: "{window.library} · {library.view} list or pictures · {library.find} search · {library.rename} rename · {library.delete} delete · ↵ use in a new session · ⌘↵ use in the last session",
      shortcuts: [
        "Everywhere: Show the Library, where your surface templates are; from the session that makes a template, that draft's view there",
        "Everywhere: Show the templates as a list or as pictures, in the Library",
        "Everywhere: Go to the search field, in the Library",
        "Everywhere: Rename the picked template, in the Library",
        "Everywhere: Move the picked template or draft to the trash, in the Library",
        "Everywhere: Use the picked template in a new session, or open the picked draft as a view, in the Library",
        "Everywhere: Use the picked template in the last session, or open the picked draft as a session, in the Library; ask Claude while you make one",
        "Everywhere: Go to the picture before or after, or from the list into the template's panel and back, in the Library; ← and → too",
      ],
      ...{ commands: ["library"], line: ["library"], views: ["library"] },
      place: "library",
      demonstration: {
        from: "templates you kept",
        steps: [
          {
            says: "{window.library} opens the Library: every template you kept, under its shelf. The picked one is whole beside them.",
            does: [{ press: "{window.library}" }],
            shows: "How it looks, with example numbers",
          },
          {
            says: "{library.view} shows them as pictures, each drawn from its file's own example data.",
            does: [{ press: "{library.view}" }],
            shows: { picked: "Pictures", in: "Show the templates as" },
          },
          {
            says: "{library.find} goes to the search, which reads the names and what each is for.",
            does: [{ press: "{library.find}" }, { write: "doorstep" }],
            shows: { gone: "Slowest pages" },
          },
        ],
      },
    },
    {
      id: "make-a-template",
      name: "Make a template",
      does: "Makes a surface template in a talk with Claude, from a sentence on what it should show or from a surface you already have via Start from a surface (previewing it on the right, with Put mine back if you already had a drawing). You see it drawn, try it with other data and can change its source. It is a draft until you name and save it, kept as you go on the Library's Drafts shelf. The view and the draft's session show the same draft and talk, and Start over begins another.",
      wayIn:
        "New template, in the Library; “make a template” in {window.palette}. Your drafts are under Drafts there, and a right-click on one opens, saves or deletes it.",
      keys: "⌘↵ ask Claude · {library.save} name and save · Esc finish later · {window.library} from the draft's session to the view",
      shortcuts: [
        "Everywhere: Name and save the picked draft, or the template you are making or changing, in the Library or in its session",
      ],
      commands: ["new-template"],
      place: "library",
      demonstration: {
        from: "a template to make",
        steps: [
          {
            says: "{window.library} opens the Library, which has New template beside its shelves.",
            does: [{ press: "{window.library}" }],
            shows: "New template",
          },
          {
            says: "Say what the template should show. It is a draft from here on, kept also when you leave.",
            does: [{ click: "New template" }, { write: "A week's late orders, as bars a day" }],
            shows: "Nothing is drawn yet",
          },
          {
            says: "⌘↵ asks Claude, in a session that works in the folder the line names.",
            does: [{ press: "⌘↵" }],
            shows: "Show as a session",
          },
          {
            says: "Claude draws it with example data. Say what to change, or go to Source and change it yourself.",
            does: [{ happens: "Claude draws the draft" }],
            shows: "Orders a day",
          },
          {
            says: "{library.save} asks for its name, when to use it and its shelf.",
            does: [{ press: "{library.save}" }],
            shows: "When to use it",
          },
        ],
      },
    },
    {
      id: "change-a-template",
      name: "Change a template",
      does: "Opens a template you kept as a draft: change its source beside its picture, with a mistake named on its line, or ask Claude to change it. Save puts it in the template's place, and what that held goes to the system's trash; if the file changed outside MoonVane meanwhile, both versions show side by side as pictures so you can keep yours, theirs or both. Until then the template stays as it was, and the change waits in the Library's Drafts.",
      wayIn:
        "Edit, beside a template in the Library, or with a right-click on it there. More, on a card of the stage's Templates tab, has it too.",
      keys: "{library.edit} · {library.save} save · ⌘↵ ask Claude · Esc finish later",
      needs: "A template you kept, of a project or your own.",
      shortcuts: ["Everywhere: Change the picked template, in the Library"],
      place: "library",
      demonstration: {
        from: "templates you kept",
        steps: [
          {
            says: "{window.library} opens the Library, with the picked template whole beside the list.",
            does: [{ press: "{window.library}" }],
            shows: "How it looks, with example numbers",
          },
          {
            says: "{library.edit} opens it to change: its source at the left, and its picture, which follows what you type.",
            does: [{ press: "{library.edit}" }],
            shows: "Finish later",
          },
          {
            says: "Steps says what is settled of it. Change at a line's end goes to where you change that.",
            does: [{ click: "Steps" }],
            shows: "Name and shelf",
          },
        ],
      },
    },
    {
      id: "use-a-template",
      name: "Use a template here",
      does: "Asks Claude for a surface that starts from a template, the project's or your own, with what this session is about.",
      wayIn:
        "The Templates tab on the stage — or /templates, {session.templates}, “Open Templates on the stage” in {window.palette}, or :templates even before the session has a surface. ↵ uses the marked one, and right-click uses one in a new session. In the Library, ↵ uses the picked one in a new session and ⌘↵ in the last session.",
      keys: "{session.templates}",
      shortcuts: ["Session: Show the Templates tab on the stage, or put it away"],
      commands: ["templates"],
      line: ["templates"],
      place: "session",
      demonstration: {
        from: "templates to use",
        steps: [
          {
            says: "Beside the surfaces, the stage has a tab for the templates you kept.",
            does: [{ press: "⌘1" }],
            shows: "Templates",
          },
          {
            says: "It shows the project's and your own, each as it looks. Filter narrows them by name and by use.",
            does: [{ click: "Templates", in: "Open surfaces" }],
            shows: "Yours, in every project",
          },
          {
            says: "Use here asks Claude for that surface, with this session's content in place of the example's.",
            does: [{ click: "Use here" }],
            shows: "Start a surface from my template",
          },
        ],
      },
    },
    {
      id: "copy-the-reply",
      name: "Copy a surface or its reply",
      does: "Copies a surface's source, or the reply it would send, to paste somewhere else.",
      wayIn: "Copy DSL in the surface's toolbar; “copy surface reply” in {window.palette}.",
      commands: ["surface-copy"],
      line: ["surface-copy"],
      place: "session",
      demonstration: {
        from: "an answer to keep",
        steps: [
          {
            says: "A surface has a source, which Claude can read in another session.",
            does: [{ press: "⌘1" }],
            shows: "Copy DSL",
          },
          {
            says: "Copy DSL copies it. In this example nothing reaches your clipboard.",
            does: [{ click: "Copy DSL" }],
            shows: "Copied.",
          },
          {
            says: "In {window.palette}, “copy surface reply” copies what Send would send.",
            does: [{ press: "{window.palette}" }, { write: "copy surface reply" }],
            shows: "Copy surface reply DSL",
          },
        ],
      },
    },
    {
      id: "maximize-the-stage",
      name: "Maximize the stage or the plan",
      does: "What stands beside the conversation takes all of the session's room until you restore it.",
      wayIn: "Maximize in its header.",
      keys: "{session.maximize} · {leader} W F",
      shortcuts: [
        "Session: Maximize the stage or the plan beside the chat, or restore it",
        "Space: Maximize the stage or the plan beside the chat, or restore it",
      ],
      commands: ["maximize-beside"],
      line: ["maximize-beside", "maximize"],
      place: "session",
      demonstration: {
        from: "two answers",
        steps: [
          {
            says: "The stage shares the room with the conversation.",
            does: [{ press: "⌘1" }],
            shows: "Wednesday stands out",
          },
          {
            says: "{leader} W F gives it all of the room. The same keys, or Esc, put it back.",
            does: [{ press: "Esc {leader} W F" }],
            shows: "Restore",
          },
        ],
      },
    },
  ],
};
