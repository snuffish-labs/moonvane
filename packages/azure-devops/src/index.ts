// What main runs of the Azure DevOps feature: the sign-in, the sync process's lifetime, the inbox, one pull request's
// files, threads and pushes, posting, fix checkouts and Claude's reads. The window gets only `./protocol`'s types.

export { authHeader, signInFile, signInOf, whoAmI } from "./account.js";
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
export { type GroupedPull, groupPulls, readSeen, reviewedHead, writeSeen } from "./inbox.js";
export { isLatestPush, pullIterations } from "./iterations.js";
export { inboxRepos, neverReadChange, readable } from "./never-read.js";
export { PostError, postOf, postReply, postReReview, postReview, readReply } from "./post.js";
export { bringInFix, checkoutFix, checkoutPull, fixState, pruneCheckouts, pushFix } from "./pull-clones.js";
export { DevOpsSync, type Synced } from "./sync-child.js";
export { pullThreads } from "./threads.js";
