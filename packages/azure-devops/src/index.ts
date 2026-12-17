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
export { rangeOf } from "./diff.js";
export { askOf } from "./first-reads.js";
export { pullKeyOf } from "./inbox.js";
export { inboxRepos, neverReadChange } from "./never-read.js";
export { postOf, readReply } from "./post.js";
export { pullThreads } from "./threads.js";
