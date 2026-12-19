import { useEffect, useRef, useState } from "react";
import { Kbd } from "../chrome/Hotkeys";
import { AppDialog } from "../ui/AppDialog";

/**
 * An image thumbnail that opens the image at full size: a click or Enter opens the viewer; Escape, an outside
 * click or Close shuts it, and focus goes back to the thumbnail.
 */
export function ImageView({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);
  return (
    <>
      <button type="button" className="img-view" aria-label={`View ${alt}`} onClick={() => setOpen(true)}>
        <img src={src} alt={alt} />
      </button>
      <AppDialog scope="image-viewer" label={alt} open={open} onOpenChange={setOpen} className="image-viewer">
        <div className="image-viewer-bar">
          <span className="image-viewer-name">{alt}</span>
          <button ref={closeRef} type="button" className="btn-ghost" onClick={() => setOpen(false)}>
            Close
            <Kbd hotkey="Escape" />
          </button>
        </div>
        <img className="image-viewer-img" src={src} alt={alt} />
      </AppDialog>
    </>
  );
}
