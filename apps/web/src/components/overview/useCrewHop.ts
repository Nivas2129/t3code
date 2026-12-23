import { type RefObject, useLayoutEffect, useRef } from "react";

import { observeResize } from "~/lib/observeResize";

interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  /** The section it stands in; null at the bar, which does not scroll. */
  readonly section: Element | null;
}

/** Layout position inside `root`; unlike a bounding box, a hop under way does not move it. */
function placeOf(element: HTMLElement, root: HTMLElement): Place {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = element;
  while (node !== null && node !== root) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return { x, y, width: element.offsetWidth, section: element.closest("section") };
}

const isRow = (element: HTMLElement) => element.dataset.crewRow !== undefined;

function placesIn(root: HTMLElement) {
  const places = new Map<string, readonly [HTMLElement, Place]>();
  for (const element of root.querySelectorAll<HTMLElement>("[data-crew], [data-crew-row]"))
    places.set(isRow(element) ? `row ${element.dataset.crewRow}` : element.dataset.crew!, [
      element,
      placeOf(element, root),
    ]);
  return places;
}

/**
 * Sprites that go to another section of `root`, or to the bar, hop there from where they stood, and
 * the rows they leave or join close up or make room.
 */
export function useCrewHop(
  root: RefObject<HTMLElement | null>,
  scroller: RefObject<HTMLElement | null>,
) {
  const places = useRef<ReturnType<typeof placesIn>>(new Map());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates DOM nodes from where the last commit placed them.
  useLayoutEffect(() => {
    const container = root.current;
    if (container === null) return;
    const before = places.current;
    const after = placesIn(container);
    places.current = after;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const scrolled = scroller.current?.scrollTop ?? 0;
    for (const entry of after) {
      const [id, [element, to]] = entry;
      const from = before.get(id)?.[1];
      if (from === undefined || from.width === 0 || to.width === 0) continue;
      const dx = from.x - to.x;
      const dy =
        from.y - to.y + (Number(from.section === null) - Number(to.section === null)) * scrolled;
      if (isRow(element)) {
        if (from.section === to.section && Math.abs(dy) > 1)
          element.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], {
            duration: 320,
            easing: "cubic-bezier(0.32, 0.72, 0, 1)",
          });
        else if (from.section !== to.section)
          // Its character is still in the air, so only the words fade in.
          element.lastElementChild?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320 });
        continue;
      }
      if (from.section === to.section) continue;
      const lift = Math.min(72, 24 + Math.hypot(dx, dy) / 8);
      const scale = from.width / to.width;
      element.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, easing: "ease-out" },
          {
            transform: `translate(${dx / 2}px, ${dy / 2 - lift}px) scale(${(1 + scale) / 2})`,
            offset: 0.5,
            easing: "ease-in",
          },
          { transform: "scale(1.08, 0.9)", offset: 0.82, easing: "ease-out" },
          { transform: "none" },
        ],
        { duration: 560 },
      );
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- replies that load on their own move the page without a commit here.
  useLayoutEffect(() => {
    const content = scroller.current?.firstElementChild;
    if (content == null) return;
    return observeResize(content, () => {
      if (root.current !== null) places.current = placesIn(root.current);
    });
  }, [root, scroller]);
}
