import { flushSync } from "react-dom";

let running: ViewTransition | undefined;

/**
 * Runs `update` in a view transition, in which the background of a choice slides to its new place. data-sliding gives
 * the names for it, only while it runs: an element with a name is drawn on top of the page.
 */
export function slideToChoice(update: () => void): void {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return update();

  const { dataset } = document.documentElement;
  dataset.sliding = "";
  const transition = document.startViewTransition(() => flushSync(update));
  running = transition;
  void transition.finished.finally(() => {
    if (running === transition) delete dataset.sliding;
  });
}
