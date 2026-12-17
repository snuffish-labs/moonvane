// What main runs of the Azure DevOps feature: the sign-in, the sync process's lifetime, the inbox, one pull request's
// files, threads and pushes, posting, fix checkouts and Claude's reads. The window gets only `./protocol`'s types.

export { authHeader, signInFile, signInOf } from "./account.js";
export { AzureDevOps } from "./azure-devops.js";
export {
  addedComments,
  allSeen,
  commentsKey,
  newComments,
  readSeenComments,
  type SeenComments,
  writeSeenComments,
} from "./comments.js";
export { pullDiff, rangeOf } from "./diff.js";
export { askOf, FirstReads, pullAskReplyOf, replyOf } from "./first-reads.js";
export { type GroupedPull, pullKeyOf } from "./inbox.js";
export { isLatestPush } from "./iterations.js";
export { inboxRepos, neverReadChange, readable } from "./never-read.js";
export { postOf, readReply } from "./post.js";
export { checkoutPull, pruneCheckouts } from "./pull-clones.js";
export { pullThreads } from "./threads.js";
