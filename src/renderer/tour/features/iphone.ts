import type { FeatureGroup } from "./feature.js";

export const IPHONE: FeatureGroup = {
  name: "On your iPhone",
  starts: async () => (await import("../../example/starts/iphone.js")).starts,
  features: [
    {
      id: "pair-a-phone",
      name: "Pair a phone",
      does: "Scan a code, and your iPhone reaches MoonVane on this computer over your own private network.",
      wayIn: "Settings › Phone › Answer from your phone, then Pair a phone.",
      needs: "Tailscale on both.",
      settings: ["phone"],
      place: "settings:phone",
      demonstration: {
        from: "no phone yet",
        steps: [
          {
            says: "While Answer from your phone is off, nothing can reach MoonVane.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }, { click: "Phone", in: "Settings sections" }],
            shows: "Answer from your phone",
          },
          {
            says: "Turn it on, and MoonVane gets an address that only your own devices open. This one is made up.",
            does: [{ click: "Answer from your phone" }],
            shows: "studio-mac.example.ts.net",
          },
          {
            says: "Pair a phone shows a code that works once, for two minutes. Point the iPhone's camera at it.",
            does: [{ click: "Pair a phone" }],
            shows: "Scan with the iPhone's camera",
          },
          {
            says: "The iPhone scanned it, and is on the list of paired phones.",
            does: [{ happens: "the iPhone scans it" }],
            shows: "Sam's iPhone",
          },
        ],
      },
    },
    {
      id: "iphone-app",
      name: "An iPhone app",
      does: "MoonVane as an app of its own on the iPhone, around the same page. It switches between your computers, and says what to check when it can't reach one.",
      wayIn: "Built and installed with Xcode on a Mac.",
      needs: "A Mac, and Tailscale on the phone.",
      place: "settings:phone",
      noDemonstration: "The app is on the iPhone, outside MoonVane's window, so the Tour can't play it here.",
    },
    {
      id: "the-list-on-the-phone",
      name: "What needs you, on the phone",
      does: "The cards that wait on top and your sessions after them, as they are now.",
      wayIn: "MoonVane on the phone's Home Screen.",
      needs: "A paired phone.",
      place: "settings:phone",
      demonstration: {
        from: "on the phone",
        steps: [
          {
            says: "This is the page on your iPhone: what needs you on top, then your other sessions.",
            does: [],
            shows: "Which filters stay when you go back?",
          },
          {
            says: "The question is answered at the computer, and leaves the phone too.",
            does: [{ happens: "Search filters is answered at the computer" }],
            shows: { gone: "Which filters stay when you go back?" },
          },
        ],
      },
    },
    {
      id: "answer-on-the-phone",
      name: "Answer a card, with Undo",
      does: "Allow, deny or answer from the phone. The answer waits as long as on the computer, so you can take it back.",
      wayIn: "A row that needs you, on the phone.",
      needs: "A paired phone.",
      place: "settings:phone",
      demonstration: {
        from: "on the phone",
        steps: [
          {
            says: "Refund table wants to run a command.",
            does: [],
            shows: "Approve Bash: git push origin refund-table",
          },
          {
            says: "Tap it to see the whole command, and what Claude just said.",
            does: [{ click: "Refund table" }],
            shows: "I want to push the branch",
          },
          {
            says: "Allow answers it. It goes in 8 seconds, and Undo takes it back until then.",
            does: [{ click: "Allow" }],
            shows: "Allowed, goes in",
          },
        ],
      },
    },
    {
      id: "write-from-the-phone",
      name: "Read and write to a session",
      does: "Read its latest turn and send it a message, which waits for the turn to end.",
      wayIn: "A session's row, on the phone.",
      needs: "A paired phone.",
      place: "settings:phone",
      demonstration: {
        from: "on the phone",
        steps: [
          {
            says: "Tap a session to read its latest turn.",
            does: [{ click: "Cart rounding" }],
            shows: "Round once, on the order",
          },
          {
            says: "Write to it as you do on the computer.",
            does: [{ click: "Message Claude" }, { write: "Then update the receipt too" }],
            shows: "Then update the receipt too",
          },
          {
            says: "Claude is working, so the message waits for the turn to end.",
            does: [{ click: "Send" }],
            shows: "Goes to Claude when this turn ends",
          },
        ],
      },
    },
    {
      id: "phone-notifications",
      name: "Notifications on the phone",
      does: "The phone tells you when a card waits and you aren't at the computer. It names the session, never the command.",
      wayIn: "Turn on, on the card over the phone's list.",
      needs: "A paired phone.",
      place: "settings:phone",
      demonstration: {
        from: "not asked about notifications",
        steps: [
          {
            says: "The phone asks once if it may tell you when something needs you.",
            does: [],
            shows: "Hear when something needs you",
          },
          {
            says: "Turn on, and iOS asks you too. In this example it gets a yes.",
            does: [{ click: "Turn on" }],
            shows: { gone: "Hear when something needs you" },
          },
          {
            says: "A notification says that Refund table needs you, not what it wants to run. Tap it, and the card opens.",
            does: [{ happens: "you tap a notification" }],
            shows: "I want to push the branch",
          },
        ],
      },
    },
    {
      id: "keep-this-computer-awake",
      name: "Keep this computer awake",
      does: "While a session works or waits for you, so your phone reaches it.",
      wayIn: "Settings › Phone › Keep this computer awake.",
      needs: "Answer from your phone on.",
      settings: ["phoneAwake"],
      place: "settings:phone",
      demonstration: {
        from: "a paired phone",
        steps: [
          {
            says: "A computer that sleeps can't be reached from your phone.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }, { click: "Phone", in: "Settings sections" }],
            shows: "Keep this computer awake",
          },
          {
            says: "With this on, it stays awake while a session works or waits for you. This example keeps nothing awake.",
            does: [{ click: "Keep this computer awake" }],
            shows: { picked: "Keep this computer awake" },
          },
        ],
      },
    },
    {
      id: "remove-a-phone",
      name: "Remove a phone",
      does: "Ends a phone's access at once, such as when you have lost it.",
      wayIn: "Remove, beside the phone in Settings › Phone.",
      needs: "A paired phone.",
      place: "settings:phone",
      demonstration: {
        from: "a paired phone",
        steps: [
          {
            says: "Settings › Phone lists each paired phone, and when it was last here.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }, { click: "Phone", in: "Settings sections" }],
            shows: "Sam's iPhone",
          },
          {
            says: "Remove ends its access at once. To come back, it has to be paired again.",
            does: [{ click: "Remove Sam's iPhone" }],
            shows: { gone: "Sam's iPhone" },
          },
        ],
      },
    },
    {
      id: "your-server-on-your-iphone",
      name: "Your server on your iPhone",
      does: "The server has the phone's page of its own, so you see its sessions, answer them and write to them with this computer closed. The phone also tells you when a session or the server itself needs you (low disk, signed-out Claude or a restart), and Settings in the server's view turns either off.",
      wayIn: "moonvane --remote-control pair, or Devices › Pair an iPhone in the server's view, and scan the code.",
      needs: "A server of your own, and Tailscale on it and on the phone.",
      place: "settings:server",
      noDemonstration: "It takes a server of your own, and the example has none.",
    },
  ],
};
