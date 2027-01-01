import type { FeatureGroup } from "./feature.js";

export const CLOUD: FeatureGroup = {
  name: "Cloud sessions",
  starts: async () => (await import("../../example/starts/cloud.js")).starts,
  features: [
    {
      id: "run-in-cloud",
      name: "Run in cloud",
      does: "Opens claude.ai with your task and the repository filled in, so the work goes on with this computer closed.",
      wayIn: "Where it runs on New session, then Run in cloud (4, or 5 once you have a server of your own).",
      needs: "A repository whose origin is on GitHub or Azure DevOps.",
      place: "home",
      demonstration: {
        from: "a repository on GitHub",
        steps: [
          {
            says: "{window.newSession} opens New session.",
            does: [{ press: "{window.newSession}" }],
            shows: "What’s next in",
          },
          {
            says: "{home.folder} picks the folder: shop-web.",
            does: [{ press: "{home.folder}" }, { click: "shop-web" }],
            shows: "What’s next in shop-web?",
          },
          {
            says: "Where it runs has Run in cloud, since the repository is on GitHub.",
            does: [{ click: "Where it runs" }],
            shows: "on claude.ai, from GitHub",
          },
          {
            says: "Pick it, and write the task.",
            does: [{ click: "Run in cloud" }, { write: "Add a CSV export to the report list." }],
            shows: "Opens claude.ai with this task filled in",
          },
          {
            says: "↵ opens claude.ai in your browser, where you send the task. Here nothing opens. The session gets a row in the sidebar.",
            does: [{ press: "↵" }],
            shows: "Nothing on GitHub yet.",
          },
        ],
      },
    },
    {
      id: "cloud-rows",
      name: "Cloud rows",
      does: "Each cloud session says where it stands: Opened, Pushed, Asks you or Done.",
      wayIn: "First under WORKSPACES in the sidebar.",
      needs: "A cloud session, and gh for its pull request.",
      place: "home",
      demonstration: {
        from: "five in the cloud",
        steps: [
          {
            says: "Cloud sessions stand first in the sidebar. The one that asks you something is at the top.",
            does: [],
            shows: "Flaky checkout test",
          },
          {
            says: "Click one that was just opened. Claude has pushed nothing yet, so it waits.",
            does: [{ click: "CSV export for reports" }],
            shows: "Nothing on GitHub yet.",
          },
          {
            says: "This one is done. It says so on its pull request.",
            does: [{ click: "Upgrade the linter" }],
            shows: "ESLint 10 is in, and lint passes.",
          },
        ],
      },
    },
    {
      id: "the-open-cloud-session",
      name: "The open cloud session",
      does: "Your task, the commits and files Claude pushed, and what it last said on the pull request.",
      wayIn: "Its row in the sidebar.",
      needs: "A cloud session.",
      views: ["cloud"],
      place: "home",
      demonstration: {
        from: "it has pushed",
        steps: [
          {
            says: "Click its row. Your task stands at the left, and what Claude pushed at the right.",
            does: [{ click: "CSV export for reports" }],
            shows: "Pushed 2 commits",
          },
          {
            says: "Claude asks something on the pull request, so the session does too. You answer on claude.ai.",
            does: [{ happens: "Claude asks on the pull request" }],
            shows: "Should the export include archived reports?",
          },
        ],
      },
    },
    {
      id: "review-a-cloud-branch",
      name: "Review its branch",
      does: "Read what the branch changed, as in any review. You write to it on claude.ai.",
      wayIn: "Review, in the open cloud session.",
      keys: "{session.review}",
      needs: "A cloud session that has pushed.",
      place: "home",
      demonstration: {
        from: "it is done",
        steps: [
          {
            says: "The session is done, with three commits on its branch.",
            does: [{ click: "CSV export for reports" }],
            shows: "Pushed 3 commits",
          },
          {
            says: "{session.review} opens Review: what the branch changed since it left main.",
            does: [{ press: "{session.review}" }],
            shows: "claude/csv-export against main",
          },
          {
            says: "Viewed on a file folds it and counts it. Comments go on claude.ai, so there are none here.",
            does: [{ click: "Viewed" }],
            shows: "1 of 6 viewed",
          },
        ],
      },
    },
    {
      id: "bring-home",
      name: "Bring home",
      does: "Makes a worktree on its branch and starts a session there, to go on with the work on this computer.",
      wayIn: "Bring home, in a cloud session that has pushed.",
      needs: "A cloud session that has pushed.",
      place: "home",
      demonstration: {
        from: "it is done",
        steps: [
          {
            says: "The session is Done, so it can come home.",
            does: [{ click: "CSV export for reports" }],
            shows: "Bring home makes a worktree on that branch and starts a session on this computer.",
          },
          {
            says: "Bring home makes a worktree on its branch and starts a session there, which first reads what was done.",
            does: [{ click: "Bring home" }, { happens: "Claude reads the branch" }],
            shows: "The CSV export is whole",
          },
        ],
      },
    },
    {
      id: "cloud-on-azure-devops",
      name: "On Azure DevOps",
      does: "A cloud session there says how it goes in its commits, so its row works the same.",
      wayIn: "Run in cloud, in a folder whose origin is on Azure DevOps.",
      needs: "A token for Azure DevOps in your claude.ai environment.",
      place: "home",
      demonstration: {
        from: "a repository on Azure DevOps",
        steps: [
          {
            says: "{window.newSession} opens New session.",
            does: [{ press: "{window.newSession}" }],
            shows: "What’s next in",
          },
          {
            says: "{home.folder} picks shop-web, which is on Azure DevOps here.",
            does: [{ press: "{home.folder}" }, { click: "shop-web" }],
            shows: "What’s next in shop-web?",
          },
          {
            says: "Run in cloud works the same. Pick it, and write the task.",
            does: [
              { click: "Where it runs" },
              { click: "Run in cloud" },
              { write: "Add a CSV export to the report list." },
            ],
            shows: "Opens claude.ai with this task filled in",
          },
          {
            says: "↵ opens claude.ai in your browser. Here nothing opens.",
            does: [{ press: "↵" }],
            shows: "Nothing on Azure DevOps yet.",
          },
          {
            says: "Claude says in its newest commit that it is done, and the row follows.",
            does: [{ happens: "Claude has pushed" }],
            shows: "From Claude’s newest commit",
          },
        ],
      },
    },
    {
      id: "open-a-pull-request",
      name: "Open a pull request…",
      does: "Claude drafts the title and the description. Nothing is sent before you press Open pull request.",
      wayIn: "In a cloud session with a pushed Azure DevOps branch.",
      keys: "⌘↵ opens it",
      needs: "A cloud session and an Azure DevOps sign-in.",
      place: "home",
      demonstration: {
        from: "done on Azure DevOps",
        steps: [
          {
            says: "The branch is pushed and has no pull request yet.",
            does: [{ click: "CSV export for reports" }],
            shows: "Open a pull request…",
          },
          {
            says: "Open a pull request… has Claude draft the title and the description. Only you see them.",
            does: [{ click: "Open a pull request…" }],
            shows: "Claude’s draft, from the 3 commits",
          },
          {
            says: "Change what you like in it.",
            does: [{ click: "Title" }, { write: "Export the report list as CSV, with tests" }],
            shows: "Claude’s draft, with your changes.",
          },
          {
            says: "⌘↵ opens it as a draft pull request, as you. Here nothing is sent.",
            does: [{ press: "⌘↵" }],
            shows: "Open pull request 482",
          },
        ],
      },
    },
  ],
};
