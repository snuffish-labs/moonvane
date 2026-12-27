// What waits on the boards NY-push and NY-comments: pushes to two reviews, and comments on a pull request of yours.

import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { BridgeData } from "./bridge.js";

const now = Date.now();
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const review = { cwd: "/Users/me/pull-clones/shop/web", state: "running" as const, startedAt: now };

export const pushed: SessionInfo[] = [
  {
    ...{ id: "1", ...review, title: "!1482 Retry failed card payments" },
    push: { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: ago(12) },
  },
  {
    ...{ id: "2", ...review, title: "!1490 Group the notification settings" },
    push: { iteration: 2, answered: null, threads: 0, by: null, at: ago(20) },
  },
];

const comment = {
  organization: "shop",
  repositoryId: "r1",
  repository: "shop-api",
  pull: 1507,
  title: "Show why a refund failed",
  comment: 1,
};
const table = "src/refunds/RefundTable.tsx";
export const commented: NonNullable<BridgeData["comments"]> = [
  {
    ...{ ...comment, thread: 4, author: "Jonas B.", path: table, line: 48, published: ago(5) },
    text: "Can this say which provider refused it? Support asks for that every time.",
  },
  {
    ...{ ...comment, thread: 5, author: "Jonas B.", path: table, line: 72, published: ago(5) },
    text: "This column is cut off when the window is 1280 wide.",
  },
  {
    ...{ ...comment, thread: 6, author: "Mira K.", path: "src/refunds/refund-reasons.ts", line: 12 },
    ...{ text: "Is “unknown” right when the provider gives no code?", published: ago(3) },
  },
];
