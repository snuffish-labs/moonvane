// How code shows in reviews (Settings › Code and diffs, SE4): what the diffs read, and the CSS that follows it.

import { type CSSProperties, createContext, useContext, useState } from "react";
import { type CodeLook, codeLookOf, DEFAULT_SETTINGS } from "../../shared/settings.js";

/** The settings as main last sent them. A review's own Unified, Split and Wrap go before them, there. */
export const CodeLooks = createContext<CodeLook>(codeLookOf(DEFAULT_SETTINGS));

/** A row's height for each size of code: about one and a half times it, on whole pixels. */
const ROWS = { 12: 18, 13: 20, 14: 22, 16: 24 } as const;

/** The code's size, its rows and its tab stops, as the tokens the diffs' CSS reads. */
export const codeLookCss = ({ codeSize, tabWidth }: CodeLook) =>
  ({
    "--code-size": `${codeSize}px`,
    "--diff-row": `${ROWS[codeSize]}px`,
    "--tab-width": String(tabWidth),
  }) as CSSProperties;

/** Whether a review shows split: as Settings says, until its own Unified or Split is pressed. */
export function useSplit(): [boolean, (split: boolean) => void] {
  const { diffLayout } = useContext(CodeLooks);
  const [picked, setPicked] = useState<boolean | null>(null);
  return [picked ?? diffLayout === "split", setPicked];
}
