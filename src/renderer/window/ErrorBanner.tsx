// Non-modal inline error banners under the title bar (docs/design/README.md: "Errors are a banner, never a modal").

import { useEffect, useState } from "react";
import type { AppError } from "../../main/app/error-banner.js";
import type { ErrorsBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";

export function ErrorBanner({ errors: source }: { errors: ErrorsBridge }) {
  const [errors, setErrors] = useState<readonly AppError[]>([]);
  useEffect(() => source.onChange(setErrors), [source]);
  if (errors.length === 0) return null;
  const dismiss = (id: string) => {
    void source.dismiss(id).catch((err: unknown) => console.error("Couldn't dismiss error banner:", err));
  };
  return (
    <div className="kd-error-banners">
      {errors.map((err) => (
        <div key={err.id} className="kd-error-banner" role="alert">
          <span className="kd-error-banner-mark" aria-hidden="true">
            ✗
          </span>
          <div className="kd-error-banner-body">
            <strong className="kd-error-banner-title">{err.title}</strong>
            {err.detail && <span className="kd-error-banner-detail">{err.detail}</span>}
          </div>
          <Button variant="quiet" onClick={() => dismiss(err.id)} aria-label={`Dismiss ${err.title}`}>
            Dismiss
          </Button>
        </div>
      ))}
    </div>
  );
}
