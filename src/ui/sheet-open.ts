/**
 * Whether an element is in a view that has stepped aside: a session under its Review tab is `hidden`, and React hides
 * the view kept behind Settings with a style.
 */
export const isAside = (el: Element) => el.closest('[hidden], [style*="display: none"]') !== null;

/** Whether a sheet or panel stands over the view, wherever it is drawn: the keys are its own then. One that `holds` an element isn't over it. */
export const sheetOpen = (holds?: Element | null) =>
  [...document.querySelectorAll('[role="dialog"]')].some((d) => !isAside(d) && !(holds && d.contains(holds)));

/** Whether a sheet dims the whole window, so that nothing under it can be used until it closes. */
export const underSheet = () => [...document.querySelectorAll(".kd-scrim")].some((scrim) => !isAside(scrim));

/**
 * Whether a layer that Esc closes first is open; one left open in a view that has stepped aside doesn't count, nor one
 * that `holds` an element or that stands in the page itself (`data-in-page`), which Esc doesn't close.
 */
export const layerOpen = (holds?: Element | null) =>
  [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]:not([data-in-page])')].some(
    (layer) => !isAside(layer) && !(holds && layer.contains(holds)),
  );
