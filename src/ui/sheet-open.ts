/** Whether a sheet or panel stands over the view, wherever it is drawn: the keys are its own then. */
export const sheetOpen = () =>
  [...document.querySelectorAll('[role="dialog"]')].some((d) => d.closest("[hidden]") === null);
