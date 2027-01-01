// Settings › Surfaces' first group (board LB-settings): what the Library holds, and where your own templates are kept.

import { useEffect, useState } from "react";
import type { TemplatesBridge } from "../../shared/ipc.js";
import type { Shelves } from "../../shared/templates.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { folderName } from "../window/sessions.js";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Everything on the shelves that were read, as "5 templates, 2 macros and 12 tokens". */
function holds({ own, projects }: Shelves): string {
  const sum = (of: (p: Shelves["projects"][number]) => unknown[]) => projects.reduce((n, p) => n + of(p).length, 0);
  const templates = own.length + sum((p) => p.templates);
  return `${count(templates, "template")}, ${count(
    sum((p) => p.macros),
    "macro",
  )} and ${count(
    sum((p) => p.tokens),
    "token",
  )}`;
}

/** Whose the templates are, as "3 templates in shop-web, 2 of your own.", or how the first one comes. */
function whose({ own, projects }: Shelves): string {
  const parts = [
    ...projects.map((p) => ({ n: p.templates.length, where: `in ${folderName(p.folder)}` })),
    { n: own.length, where: "of your own" },
  ].filter(({ n }) => n > 0);
  if (parts.length === 0) return "Save as template, on a surface, makes the first.";
  return `${parts.map(({ n, where }, i) => `${i === 0 ? count(n, "template") : n} ${where}`).join(", ")}.`;
}

/** The projects whose shelf isn't read, which the counts leave out. */
const unread = ({ projects }: Shelves) => projects.filter((p) => !p.trusted).map((p) => folderName(p.folder));

export function SurfacesLibrary({
  templates,
  folder,
  libraryKey,
  onLibrary,
  onOpenFolder,
}: {
  templates: Pick<TemplatesBridge, "list" | "onChange">;
  /** The key that shows the Library, for its chip. */
  libraryKey: string;
  onLibrary: () => void;
  /** Where your own templates are kept, as Settings shows a path. */
  folder: string;
  onOpenFolder: () => void;
}) {
  const [shelves, setShelves] = useState<Shelves | { error: string } | null>(null);
  useEffect(() => {
    let current = true;
    const read = () =>
      templates.list().then(
        (listed) => current && setShelves(listed),
        (err: unknown) => current && setShelves({ error: errorText(err) }),
      );
    void read();
    const stop = templates.onChange(() => void read());
    return () => {
      current = false;
      stop();
    };
  }, [templates]);
  const read = shelves !== null && !("error" in shelves) ? shelves : null;
  const left = read ? unread(read) : [];
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Library</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label">{read ? holds(read) : "Templates, macros and tokens"}</span>
            {shelves === null && <span className="kd-settings-note">Reading your shelves…</span>}
            {read && <span className="kd-settings-note">{whose(read)}</span>}
            {left.length > 0 && (
              <span className="kd-settings-note">Not counted, as trust isn't remembered there: {left.join(", ")}.</span>
            )}
            {read?.ownProblem && (
              <span className="kd-settings-note kd-settings-error">
                Can't read your own templates: {read.ownProblem}
              </span>
            )}
            {shelves !== null && "error" in shelves && (
              <span className="kd-settings-note kd-settings-error">Can't read the shelves: {shelves.error}</span>
            )}
          </div>
          <Button variant="secondary" kbd={libraryKey} onClick={onLibrary}>
            Open the Library
          </Button>
        </div>
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label">Your own templates are kept in</span>
            <span className="kd-settings-note">{folder}</span>
          </div>
          <Button variant="secondary" onClick={onOpenFolder}>
            Open the folder
          </Button>
        </div>
      </div>
    </div>
  );
}
