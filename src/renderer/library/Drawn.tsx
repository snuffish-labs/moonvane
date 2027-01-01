import { type JsonObject, type MacroSet, printedData } from "@moonvane/dsl";
import { useMemo } from "react";
import { errorText } from "../error-text.js";
import { SurfaceHostContext, useSurfaceHost } from "../surface/host.js";
import { SurfaceRenderer } from "../surface/SurfaceRenderer.js";
import { withMacros } from "./shelves.js";

/**
 * A template's surface as it looks, drawn by the app's own renderer with the data its file shows, or with `data` in
 * place of that, and the macros of its kit. It is only looked at here: nothing in it answers, and a drawing with code
 * doesn't run.
 */
export function Drawn({ source, macros, data }: { source: string; macros: MacroSet; data?: JsonObject | undefined }) {
  const host = useSurfaceHost();
  const browsing = useMemo(() => ({ ...host, browsing: true as const }), [host]);
  const read = useMemo(() => {
    try {
      return { data: printedData(source), problem: null };
    } catch (err) {
      return { data: {}, problem: errorText(err) };
    }
  }, [source]);
  const dsl = useMemo(() => withMacros(source, macros), [source, macros]);
  return (
    <SurfaceHostContext value={browsing}>
      {read.problem && !data && (
        <p className="kd-library-error" role="alert">
          Its example data can't be read: {read.problem}
        </p>
      )}
      <SurfaceRenderer dsl={dsl} data={data ?? read.data} readOnly />
    </SurfaceHostContext>
  );
}
