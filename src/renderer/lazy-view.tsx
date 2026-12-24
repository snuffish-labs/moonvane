import { type ComponentType, lazy } from "react";

/** The views whose code couldn't be read, each with how to ask for it once more. */
const failed = new Set<() => void>();

/** Asks again for the code that couldn't be read, when a view that needs it is drawn next. */
export function forgetFailedLoads(): void {
  for (const ask of failed) ask();
  failed.clear();
}

/** A view whose code is read when it is first drawn. React's `lazy` alone keeps a failed read for good. */
export function lazyView<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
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
  let View = ask();
  // biome-ignore lint/correctness/noComponentHookFactories: called once per view, as its module loads, like `lazy`
  return function LazyView(props: P) {
    return <View {...props} />;
  };
}
