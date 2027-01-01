// A template as it looks, small (plan LB6, boards LB-stage and LB-home): the app's own drawing of its surface, with
// the example data its file begins with. Nothing in it can be used, and a drawing with code never runs for a picture.

import { type DslNode, type JsonObject, parseAndValidateSurface } from "@moonvane/dsl";
import { useEffect, useMemo, useState } from "react";
import type { TemplatesBridge } from "../../shared/ipc.js";
import type { TemplateRef } from "../../shared/templates.js";
import { errorText } from "../error-text.js";
import { SurfaceRenderer } from "../surface/SurfaceRenderer.js";
import "./templates.css";

const hasCode = (node: DslNode): boolean => node.kind === "sandbox" || node.children.some(hasCode);

/** The example data in the `# $data:` comment a template's file begins with; none when it has no such line. */
function exampleData(source: string): JsonObject {
  const [, json] = /^# \$data: (.*)$/m.exec(source) ?? [];
  if (json === undefined) return {};
  const data: unknown = JSON.parse(json);
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("its data is no object");
  return data as JsonObject;
}

type Pictured = { surface: DslNode; data: JsonObject } | { why: string };

/** What to draw of a template's source, or why nothing is drawn. */
function pictured(source: string): Pictured {
  try {
    const { surface, diagnostics } = parseAndValidateSurface(source);
    const error = diagnostics.find((d) => d.severity === "error");
    if (!surface || error) return { why: `No picture: ${error?.message ?? "the file has no surface"}` };
    // A template with a `sandbox` is code. Browsing is no reason to run it.
    if (hasCode(surface)) return { why: "A drawing with code. It runs when you use the template, not for a picture." };
    return { surface, data: exampleData(source) };
  } catch (err) {
    return { why: `No picture: ${errorText(err)}` };
  }
}

/** The picture of the template at `at`, read when it is first shown, and again when its file `changed` or its kit's `macros` did. */
export function TemplatePicture(props: {
  read: TemplatesBridge["read"];
  at: TemplateRef;
  changed: number;
  macros: string | undefined;
  size: "card" | "tile";
}) {
  const { read, at, changed, macros, size } = props;
  const [source, setSource] = useState<string | Error | null>(null);
  const { shelf, file } = at;
  const folder = at.shelf === "project" ? at.folder : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of the file or of its kit's macros is when to read it again.
  useEffect(() => {
    let shown = true;
    read(folder === null ? { shelf: "own", file } : { shelf: "project", folder, file }, true).then(
      (text) => shown && setSource(text),
      (err: unknown) => shown && setSource(new Error(errorText(err))),
    );
    return () => {
      shown = false;
    };
  }, [read, shelf, folder, file, changed, macros]);
  const picture = useMemo<Pictured | null>(() => {
    if (source === null) return null;
    return source instanceof Error ? { why: `No picture: ${source.message}` } : pictured(source);
  }, [source]);
  return (
    <div className="kd-template-picture" data-size={size}>
      {picture && "why" in picture && <span className="kd-template-picture-none">{picture.why}</span>}
      {picture && "surface" in picture && (
        <div className="kd-template-picture-page" aria-hidden="true" inert>
          <SurfaceRenderer surface={picture.surface} data={picture.data} readOnly />
        </div>
      )}
    </div>
  );
}
