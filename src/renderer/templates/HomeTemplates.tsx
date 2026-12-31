// New session's templates (plan LB6, board LB-home): the three used last, where the starters stand. Picking one puts
// it on the message box, and the session's first message asks for its surface.

import type { ReactNode } from "react";
import type { TemplatesBridge } from "../../shared/ipc.js";
import type { PickedTemplate } from "../parts/use-template.js";
import { type Shelved, shelvesFor, useShelves } from "./shelves.js";
import { TemplatePicture } from "./TemplatePicture.js";
import "./templates.css";

const SHOWN = 3;

const sameAs = (picked: PickedTemplate | null, { at }: Shelved) =>
  picked !== null &&
  picked.shelf === at.shelf &&
  picked.file === at.file &&
  (picked.shelf === "own" || (at.shelf === "project" && picked.folder === at.folder));

/** `children`, the starters, stand until a template of `folder`'s project or of your own has been used. */
export function HomeTemplates(props: {
  templates: Pick<TemplatesBridge, "list" | "read" | "onChange">;
  folder: string | null;
  picked: PickedTemplate | null;
  /** Null takes the picked one off again. */
  onPick: (template: PickedTemplate | null) => void;
  children: ReactNode;
}) {
  const { shelves, error } = useShelves(props.templates);
  const { project, own } = shelvesFor(shelves, props.folder);
  const last = [...project, ...own]
    .filter(({ template }) => template.used !== null)
    .sort((a, b) => (b.template.used ?? 0) - (a.template.used ?? 0))
    .slice(0, SHOWN);
  if (error) {
    return (
      <>
        <p className="kd-empty-error" role="alert">
          {error}
        </p>
        {props.children}
      </>
    );
  }
  // The starters would only flash by while the shelves are read.
  if (shelves === null) return null;
  if (last.length === 0) return props.children;
  return (
    <section className="kd-home-templates" aria-labelledby="kd-home-templates">
      <h3 id="kd-home-templates" className="kd-templates-caps">
        Start from a template
      </h3>
      <div className="kd-template-tiles">
        {last.map((shelved) => {
          const { template, at } = shelved;
          const picked = sameAs(props.picked, shelved);
          return (
            <div key={`${at.shelf}/${at.file}`} className="kd-template-tile" data-picked={picked || undefined}>
              <TemplatePicture read={props.templates.read} at={at} changed={template.changed} size="tile" />
              <button
                type="button"
                className="kd-template-tile-pick"
                aria-pressed={picked}
                onClick={() => props.onPick(picked ? null : { ...at, name: template.name })}
              >
                <strong>{template.name}</strong>
                {template.when && <span>{template.when}</span>}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
