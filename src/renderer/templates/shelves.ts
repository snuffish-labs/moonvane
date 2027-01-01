// The shelves of templates as a view lists them (plan LB6): read when it opens, and again when a file changes.

import { useEffect, useState } from "react";
import type { TemplatesBridge } from "../../shared/ipc.js";
import type { ProjectShelf, Shelves, Template, TemplateRef, WorktreeShelf } from "../../shared/templates.js";
import { errorText } from "../error-text.js";
import { folderName, repositoryAt } from "../window/sessions.js";

/** A template with where it is, so it can be read and used, and the text of its kit's macros, which its picture uses. */
export type Shelved = { template: Template; at: TemplateRef; macros?: string | undefined };

/** The shelves for a session in `cwd`, null until they are read, and why they couldn't be. */
export function useShelves(
  templates: Pick<TemplatesBridge, "list" | "onChange">,
  cwd: string | null,
): {
  shelves: Shelves | null;
  error: string | null;
} {
  const [shelves, setShelves] = useState<Shelves | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // An answer that an older list gives late isn't how the shelves are now.
    let latest = 0;
    const list = () => {
      latest += 1;
      const asked = latest;
      return templates.list(cwd ?? undefined).then(
        (listed) => {
          if (asked !== latest) return;
          setShelves(listed);
          setError(null);
        },
        (err: unknown) => asked === latest && setError(`Couldn't read your templates: ${errorText(err)}`),
      );
    };
    void list();
    const off = templates.onChange(() => void list());
    return () => {
      latest = -1;
      off();
    };
  }, [templates, cwd]);
  return { shelves, error };
}

const plain = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();

/** The shelf of the worktree MoonVane made that `cwd` is; null for any other folder. */
export const worktreeIn = (shelves: Shelves | null, cwd: string | null): WorktreeShelf | null =>
  shelves?.worktree?.folder === cwd ? (shelves?.worktree ?? null) : null;

/** The worktree as its session's row names it: `shop-web @ late-orders`, or the repository alone on no branch. */
export const worktreeName = ({ checkout, branch }: WorktreeShelf) => repositoryAt(checkout, branch ?? undefined);

/** Who else has the `count` templates that only the worktree has, and when. */
export function othersGet({ checkout, branch }: WorktreeShelf, count: number): string {
  const [them, they] = count === 1 ? ["it", "it is"] : ["them", "they are"];
  return `Other ${folderName(checkout)} sessions get ${them} once ${branch === null ? they : `${branch} is`} merged.`;
}

/**
 * The templates a session in `cwd` can start from: its project's, then your own. One with an error is left out, except
 * for a worktree's own templates (returned in `broken`), which the Library doesn't list. With no folder yet, as on New
 * session, they are your own. In a worktree MoonVane made the project's are its repository's, and `branch` has those
 * only the worktree has. One that both have in two versions is the worktree's, and comes once.
 */
export function shelvesFor(
  shelves: Shelves | null,
  cwd: string | null,
): {
  worktree: WorktreeShelf | null;
  branch: Shelved[];
  broken: Shelved[];
  folder: string | null;
  project: Shelved[];
  own: Shelved[];
} {
  const toShelved = ({ folder, macrosSource: macros }: ProjectShelf, templates: readonly Template[]): Shelved[] =>
    templates.map((template) => ({ template, at: { shelf: "project", folder, file: template.file }, macros }));
  const on = (shelf: ProjectShelf, templates: readonly Template[]): Shelved[] =>
    toShelved(
      shelf,
      templates.filter((t) => t.problem === null),
    );
  const worktree = worktreeIn(shelves, cwd);
  const folder = worktree?.repository ?? cwd;
  const kit = shelves?.projects.find((p) => p.folder === folder);
  // What is only out of date isn't the branch's: the repository's own stands for it.
  const current = worktree?.templates.filter((t) => !worktree.behind.includes(t.file)) ?? [];
  const here = worktree ? on(worktree, current) : [];
  const shared = here.filter(({ template }) => worktree?.shared.includes(template.file));
  const branch = here.filter((one) => !shared.includes(one));
  // One already broken in the repository is shown in the Library; one added or broken on this branch isn't.
  const kitBroken = new Set(kit?.templates.filter((t) => t.problem !== null).map((t) => t.file) ?? []);
  const broken = worktree
    ? toShelved(
        worktree,
        current.filter((t) => t.problem !== null && !kitBroken.has(t.file)),
      )
    : [];
  const files = new Set([...here, ...broken].map(({ template }) => template.file));
  const behind = worktree?.behind ?? [];
  const names = new Set(branch.map(({ template }) => plain(template.name)));
  // Those the worktree lacks: one it has under another file name, by the same name, is the worktree's. One it is only
  // behind on is there by its own file, whatever else has its name.
  const theirs = (kit ? on(kit, kit.templates) : []).filter(
    ({ template: { file, name } }) => !files.has(file) && (behind.includes(file) || !names.has(plain(name))),
  );
  // What both have the same is read where the session works, which Claude can do too.
  const project = [...shared, ...theirs];
  const own = (shelves?.own ?? [])
    .filter((t) => t.problem === null)
    .map((template): Shelved => ({ template, at: { shelf: "own", file: template.file } }));
  return { worktree, branch, broken, folder, project, own };
}
