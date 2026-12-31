import { printedData } from "@moonvane/dsl";
import { useMemo } from "react";
import { errorText } from "../error-text.js";
import { SurfaceHostContext, useSurfaceHost } from "../surface/host.js";
import { SurfaceRenderer } from "../surface/SurfaceRenderer.js";

/**
 * A template's surface as it looks, drawn by the app's own renderer with the data its file shows. It is only looked at
 * here: nothing in it answers, and a drawing with code doesn't run.
 */
export function Drawn({ source }: { source: string }) {
  const host = useSurfaceHost();
  const browsing = useMemo(() => ({ ...host, browsing: true as const }), [host]);
  const read = useMemo(() => {
    try {
      return { data: printedData(source), problem: null };
    } catch (err) {
      return { data: {}, problem: errorText(err) };
    }
  }, [source]);
  return (
    <SurfaceHostContext value={browsing}>
      {read.problem && (
        <p className="kd-library-error" role="alert">
          Its example data can't be read: {read.problem}
        </p>
      )}
      <SurfaceRenderer dsl={source} data={read.data} readOnly />
    </SurfaceHostContext>
  );
}
