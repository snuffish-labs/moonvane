// What main runs of the Azure DevOps feature: the sign-in, the sync process's lifetime, the inbox, one pull request's
// files, threads and pushes, posting, fix checkouts, Claude's reads and new reviewer comments. The window gets only
// `./protocol`'s types.

export { signInFile, signInOf } from "./account/account.js";
export { inboxRepos, neverReadChange } from "./account/never-read.js";
export { avatarRefOf } from "./api/avatar.js";
export { SignInRefused, Unreachable } from "./api/get.js";
export { AzureDevOps } from "./azure-devops.js";
export { mergeOf } from "./pulls/merge.js";
export type { DraftPull } from "./pulls/open-pull.js";
export { postLeftOf, postOf } from "./pulls/post.js";
export { criteriaToCheck } from "./work/criteria.js";
export { beforeOf } from "./work/history.js";
export { pictureOf, sessionItemOf, setAsideOf, workItemKeyOf } from "./work/item.js";
export { linkAskOf } from "./work/links.js";
export { type Approved, Outbox, seenOf } from "./work/outbox.js";
export { moreOf, searchOf } from "./work/search.js";
export { dropOf, editOf, linkedPullOf, moveOf, newTasksOf, replyToOf } from "./work/write.js";
