// What a pull request says that a sheet shows before main sends it: a cloud session's (plan CA4), as Claude drafts it, and
// one from a session on this computer.

import type { LandingHost } from "./landing.js";

/** The most Azure DevOps takes of each, so that what the sheet shows is what is sent. */
export const TITLE_MAX = 400;
export const DESCRIPTION_MAX = 4000;

/** The most GitHub takes of each. */
const GITHUB = { title: 256, description: 65_536 };

/** The most of each that the host a pull request is opened on takes. */
export const mostOn = (host: LandingHost) =>
  host === "github" ? GITHUB : { title: TITLE_MAX, description: DESCRIPTION_MAX };

export type PullText = { title: string; description: string };
