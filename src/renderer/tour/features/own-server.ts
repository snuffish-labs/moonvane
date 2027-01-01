import type { FeatureGroup } from "./feature.js";

export const OWN_SERVER: FeatureGroup = {
  name: "Your own server",
  features: [
    {
      id: "your-own-server",
      name: "Sessions on your own server",
      does: "Runs sessions on a Linux server of your own, so they go on with this computer closed. They stand among yours, and you read, write and answer as in the others.",
      wayIn:
        "Settings › Your server, with the address you use after ssh. Then Where it runs on New session, and Run on your server (4).",
      needs: "A server set up with moonvane --remote-control, that you reach over SSH with a key.",
      settings: ["server"],
      place: "settings:server",
      noDemonstration: "It takes a server of your own, and the example has none.",
    },
    {
      id: "look-after-your-server",
      name: "Look after your server",
      does: "Shows how your server is, also in Settings' list: its sessions, its accounts, its repositories and its version. You can pause it, sign it out and delete a repository there, once you have read what only the server has of it.",
      wayIn: "Settings › Your server.",
      needs: "A server of your own that MoonVane reaches.",
      place: "settings:server",
      noDemonstration: "It takes a server of your own, and the example has none.",
    },
  ],
};
