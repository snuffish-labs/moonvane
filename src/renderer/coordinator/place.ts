/** The tabs over a coordinator's view, in the order they stand in. */
export const COORDINATOR_TABS = ["Conversation", "Landing", "Notes", "Rules"] as const;
export type CoordinatorTab = (typeof COORDINATOR_TABS)[number];

/** The tab in front, and the key of the draft Rules opens at. */
export type Page = { tab: CoordinatorTab; draft?: string };
export const CONVERSATION: Page = { tab: "Conversation" };
