import { createContext, useContext } from "react";
import { linesOf, type Spot } from "../review/comments.js";
import type { AskedAt } from "../review/find-asked.js";
import { fileName } from "./files.js";
import { FileLinkContext, FilePlaceContext, FileRefButton, LinkErrors } from "./Markdown.js";

/** Goes to the lines a question is about in the session's Review; none where the lines are in the view around it. */
export const OpenAskedContext = createContext<((at: AskedAt) => void) | undefined>(undefined);

/** The lines a question is about, and what they read when it was asked, as a link to them. */
export function AskedPlace({ about, code = null }: { about: Spot; code?: string | null }) {
  const openAsked = useContext(OpenAskedContext);
  const lines = `${fileName(about.path)}:${linesOf(about)}`;
  const link = (
    <FileRefButton path={about.path} line={String(about.line)}>
      {about.removed ? `${lines}, removed` : lines}
    </FileRefButton>
  );
  const inReview = openAsked && (
    <FileLinkContext.Provider value={() => openAsked({ asked: about, code })}>
      <FilePlaceContext.Provider value="Review">{link}</FilePlaceContext.Provider>
    </FileLinkContext.Provider>
  );
  return (
    <span className="kd-ask-about" title={about.path}>
      {/* Elsewhere the link goes by the file's lines now, which a removed one isn't among. */}
      <LinkErrors>{inReview ?? (about.removed ? `${lines}, removed` : link)}</LinkErrors>
    </span>
  );
}
