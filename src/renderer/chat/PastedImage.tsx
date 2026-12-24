import { Suspense, useState } from "react";
import { lazyView } from "../lazy-view.js";

// The drawing tools load when an image is first opened, so the window's first paint doesn't carry them (PB5).
const ImageViewer = lazyView(async () => (await import("./ImageViewer.js")).ImageViewer);

/** A pasted image's thumbnail, which opens the image to draw on. */
export function PastedImage({ src, alt, onDrawn }: { src: string; alt: string; onDrawn: (file: File) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="kd-thumb" aria-label={`View ${alt}`} onClick={() => setOpen(true)}>
        <img src={src} alt={alt} />
      </button>
      {open && (
        <Suspense fallback={null}>
          <ImageViewer src={src} alt={alt} onDrawn={onDrawn} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
