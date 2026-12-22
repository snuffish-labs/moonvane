import type { Work } from "@moonvane/azure-devops/protocol";
import { useEffect, useState } from "react";
import type { OpenItem } from "./item/WorkItemPage.js";

/** The item open in DevOps, last, after those it was opened from. A sign-out or a new sign-in closes them. */
export function useOpenItems(work: Work): [readonly OpenItem[], (open: readonly OpenItem[]) => void] {
  const [open, setOpen] = useState<readonly OpenItem[]>([]);
  const gone = work.state === "signed-out" || work.state === "syncing";
  useEffect(() => {
    if (gone) setOpen([]);
  }, [gone]);
  return [open, setOpen];
}
