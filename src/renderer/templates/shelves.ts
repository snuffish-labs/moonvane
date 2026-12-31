// The shelves of templates as a view lists them (plan LB6): read when it opens, and again when a file changes.

import { useEffect, useState } from "react";
import type { TemplatesBridge } from "../../shared/ipc.js";
import type { Shelves, Template, TemplateRef } from "../../shared/templates.js";
import { errorText } from "../error-text.js";

/** A template with where it is, so it can be read and used. */
export type Shelved = { template: Template; at: TemplateRef };

/** The shelves, null until they are read, and why they couldn't be. */
export function useShelves(templates: Pick<TemplatesBridge, "list" | "onChange">): {
  shelves: Shelves | null;
  error: string | null;
} {
  const [shelves, setShelves] = useState<Shelves | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let shown = true;
    const list = () =>
      templates.list().then(
        (listed) => {
          if (!shown) return;
          setShelves(listed);
          setError(null);
        },
        (err: unknown) => shown && setError(`Couldn't read your templates: ${errorText(err)}`),
      );
    void list();
    const off = templates.onChange(() => void list());
    return () => {
      shown = false;
      off();
    };
  }, [templates]);
  return { shelves, error };
}

/**
 * The templates a session in `cwd` can start from: its project's, then your own. One with an error is left out. With no
 * folder yet, as on New session, they are your own.
 */
export function shelvesFor(shelves: Shelves | null, cwd: string | null): { project: Shelved[]; own: Shelved[] } {
  const fine = (t: Template) => t.problem === null;
  const kit = shelves?.projects.find((p) => p.folder === cwd);
  const at = (folder: string, file: string): TemplateRef => ({ shelf: "project", folder, file });
  return {
    project: kit ? kit.templates.filter(fine).map((template) => ({ template, at: at(kit.folder, template.file) })) : [],
    own: (shelves?.own ?? []).filter(fine).map((template) => ({ template, at: { shelf: "own", file: template.file } })),
  };
}
