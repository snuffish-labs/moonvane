import { type ComponentType, lazy, useState } from "react";

/** The views whose code couldn't be read, each with how to ask for it once more. */
const failed = new Set<() => void>();

/** Asks again for the code that couldn't be read, when a view that needs it is drawn next. */
export function forgetFailedLoads(): void {
  for (const ask of failed) ask();
  failed.clear();
}

/** A view whose code is read when it is first drawn, or before that with `read`. */
export type LazyView<P extends object> = ComponentType<P> & { read: () => Promise<void> };

/** A view whose code is read when it is first drawn. React's `lazy` alone keeps a failed read for good. */
export function lazyView<P extends object>(load: () => Promise<ComponentType<P>>): LazyView<P> {
  const ask = () =>
    lazy(async () => {
      try {
        return { default: await load() };
      } catch (err) {
        // Not asked for here: React draws again on a failure, so a file that is gone would be asked for forever.
        failed.add(() => {
          View = ask();
        });
        throw err;
      }
    });
  let View: ComponentType<P> = ask();
  // biome-ignore lint/correctness/noComponentHookFactories: called once per view, as its module loads, like `lazy`
  function LazyView(props: P) {
    // The same as long as it stands: code that is read meanwhile would else draw the view anew.
    const [Own] = useState(() => View);
    return <Own {...props} />;
  }
  /** Reads the code ahead, so the first draw has the view itself: React holds back what follows a `lazy` for 300 ms. */
  const read = async () => {
    View = await load();
  };
  return Object.assign(LazyView, { read });
}
