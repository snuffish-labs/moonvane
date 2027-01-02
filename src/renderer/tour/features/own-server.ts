import type { FeatureGroup } from "./feature.js";

export const OWN_SERVER: FeatureGroup = {
  name: "Your own server",
  features: [
    {
      id: "your-own-server",
      name: "Sessions on your own server",
      does: "Runs sessions on a Linux server of your own, so they go on with this computer closed. They stand among yours, and you read, write, answer and review as in the others.",
      wayIn:
        "Settings › Your server, with the address you use after ssh. Then Where it runs on New session, and Run on your server (4).",
      needs: "A server set up with moonvane --remote-control, that you reach over SSH with a key.",
      settings: ["server"],
      place: "settings:server",
      noDemonstration: "It takes a server of your own, and the example has none.",
    },
    {
      id: "bring-home-from-your-server",
      name: "Bring a session home from your server",
      does: "Has a session of your server go on here, with its conversation, its branch and the files that aren't committed. It gets a worktree of your own clone.",
      wayIn:
        "Where the title bar says its place, such as north · acme/shop-web, then On this Mac (2). Or Bring home in the right-click menu of its row.",
      needs: "A server of your own that MoonVane reaches, and your own clone of the repository here.",
      place: "settings:server",
      noDemonstration: "It takes a server of your own, and the example has none.",
    },
    {
      id: "look-after-your-server",
      name: "Look after your server",
      does: "Shows how your server is, also in Settings' list: its sessions, its providers and code hosts, its repositories and its version. You can pause it, switch its default AI provider, sign it out and delete a repository there, once you have read what only the server has of it. Where you trust a repository's settings for good, its row says so and takes that back.",
      wayIn: "Settings › Your server.",
      needs: "A server of your own that MoonVane reaches.",
      place: "settings:server",
      noDemonstration: "It takes a server of your own, and the example has none.",
    },
    {
      id: "limit-your-server",
      name: "Limit your server",
      does: "Picks how many sessions work on your server at the same time, how long they go on without you, and from which share of Claude's 5-hour limit nothing new starts. A session that has to wait says so on its row.",
      wayIn: "Limits under Settings › Your server, or moonvane --remote-control limits on the server.",
      needs: "A server of your own that MoonVane reaches.",
      place: "settings:server",
      noDemonstration: "It takes a server of your own, and the example has none.",
    },
    {
      id: "your-servers-view",
      name: "Your server's own view",
      does: "Shows in Settings what moonvane --remote-control shows in a terminal on the server. Sign in, Clone, Read them and Update open it on that, so you needn't go to the server for them.",
      wayIn: "⇥ on Your server in Settings' list, or Its view at the top of its page.",
      needs: "A server of your own that MoonVane reaches.",
      place: "settings:server",
      noDemonstration: "It takes a server of your own, and the example has none.",
    },
  ],
};
