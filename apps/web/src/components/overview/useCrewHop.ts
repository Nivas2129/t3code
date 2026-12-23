import { type RefObject, useLayoutEffect, useRef } from "react";

interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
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
  return { x, y, width: element.offsetWidth };
}

/** Sprites that change place inside `root` hop there from where they stood. */
export function useCrewHop(root: RefObject<HTMLElement | null>) {
  const places = useRef(new Map<string, Place>());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates DOM nodes from where the last commit placed them.
  useLayoutEffect(() => {
    const container = root.current;
    if (container === null) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, Place>();
    for (const element of container.querySelectorAll<HTMLElement>("[data-crew]")) {
      const id = element.dataset.crew!;
      const to = placeOf(element, container);
      const from = places.current.get(id);
      next.set(id, to);
      if (still || from === undefined || from.width === 0 || to.width === 0) continue;
      const dx = from.x - to.x;
      const dy = from.y - to.y;
      if (Math.abs(dx) + Math.abs(dy) < 32) continue;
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
    places.current = next;
  });
}
