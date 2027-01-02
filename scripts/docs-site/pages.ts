/** The site's list of pages: the groups Snuffish saw in the picked drawing (#2831), in reading order. */
export interface Group {
  name: string;
  /** Paths under `docs/`, without `.md`. */
  pages: readonly string[];
  /** The front page's tile: a guide picture, how wide it is drawn, and where its top left corner stands. */
  tile?: { picture: string; width: number; x: number; y: number };
}

const guide = (...names: string[]) => names.map((name) => `guide/${name}`);

export const GROUPS: readonly Group[] = [
  {
    name: "Start here",
    pages: guide("getting-started", "take-the-tour", "get-a-newer-build", "when-something-goes-wrong"),
    tile: { picture: "tour", width: 800, x: 0, y: -22 },
  },
  {
    name: "Sessions",
    pages: guide(
      "start-a-session",
      "use-other-providers",
      "answer-from-needs-you",
      "work-in-workspaces",
      "work-in-a-new-worktree",
      "attach-files-to-a-message",
      "draw-on-a-pasted-image",
      "hand-off-to-a-new-session",
      "start-a-session-on-a-schedule",
      "run-commands-in-a-terminal",
      "watch-your-app-beside-a-session",
      "let-claude-use-another-app",
      "run-work-in-the-cloud",
      "run-sessions-on-your-own-server",
      "use-it-from-your-iphone",
      "install-the-iphone-app",
    ),
    tile: { picture: "chat", width: 720, x: -120, y: 0 },
  },
  {
    name: "Review",
    pages: guide("review-changes", "review-a-teammates-pr", "work-through-comments-on-your-pr"),
    tile: { picture: "review", width: 720, x: -270, y: -42 },
  },
  {
    name: "Bigger work",
    pages: guide("run-a-plan-as-phases", "work-with-a-coordinator"),
    tile: { picture: "coordinator-working", width: 720, x: -129, y: -46 },
  },
  {
    name: "GitHub and Azure DevOps",
    pages: guide("work-with-github", "see-your-work-in-azure-devops", "watch-your-pipelines"),
    tile: { picture: "devops-board", width: 720, x: -120, y: -20 },
  },
  {
    name: "Make it yours",
    pages: guide(
      "use-the-keyboard",
      "find-anything",
      "keep-surface-templates",
      "change-settings",
      "use-your-claude-ai-connectors",
      "add-servers-and-plugins",
      "see-what-moonvane-uses",
    ),
    tile: { picture: "command-line", width: 980, x: -163, y: -400 },
  },
  {
    name: "Look up",
    pages: ["keys", "settings", "features", "profile", "server-command", "dsl-surfaces", "ipc"].map(
      (name) => `reference/${name}`,
    ),
  },
];

/** The front page's three cards. */
export const STARTERS: readonly { page: string; says: string }[] = [
  { page: "guide/getting-started", says: "From a fresh clone to a reviewed change, in about ten minutes." },
  { page: "guide/take-the-tour", says: "See each feature at work before you use it." },
  { page: "guide/when-something-goes-wrong", says: "Find the symptom, and fix it." },
];
