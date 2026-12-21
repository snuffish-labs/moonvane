import { createContext } from "react";

/** Opens Review at the file a `source` names, or null when the session hasn't changed it. */
export type SourceReview = (source: string) => (() => void) | null;

/** The session's way from a mockup to its file's diff; outside a session, such as in History, there is none. */
export const SourceReviewContext = createContext<SourceReview>(() => null);
