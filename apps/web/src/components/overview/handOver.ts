const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A small start, as when someone hears their name. */
export function perkUp(character: Element | null | undefined) {
  if (character == null || still()) return;
  character.animate(
    [
      { transform: "none" },
      { transform: "scale(1.05, 0.94)", offset: 0.3 },
      { transform: "translateY(-5%) scale(0.98, 1.03)", offset: 0.65 },
      { transform: "none" },
    ],
    { duration: 260, easing: "ease-out" },
  );
}

/** What was written folds into a note and flies to the character, who catches it. */
export async function handOver(
  text: string,
  from: HTMLElement | null,
  character: Element | null | undefined,
) {
  if (from === null || character == null || still()) return;
  const start = from.getBoundingClientRect();
  const end = character.getBoundingClientRect();
  const note = from.ownerDocument.createElement("span");
  note.ariaHidden = "true";
  note.className =
    "pointer-events-none fixed z-50 max-w-72 truncate rounded-md border border-border bg-card px-2.5 py-1 text-sm text-card-foreground shadow-lg/10";
  note.textContent = text;
  note.style.left = `${start.left}px`;
  note.style.top = `${start.top}px`;
  from.ownerDocument.body.append(note);
  const dx = end.left + end.width / 2 - start.left - note.offsetWidth / 2;
  const dy = end.top + end.height * 0.6 - start.top - note.offsetHeight / 2;
  const flight = note.animate(
    [
      { transform: "none", opacity: 1, easing: "cubic-bezier(0.3, 0, 0.6, 1)" },
      {
        transform: `translate(${dx * 0.55}px, ${dy - 28}px) rotate(-6deg) scale(0.7)`,
        opacity: 1,
        offset: 0.6,
        easing: "ease-in",
      },
      { transform: `translate(${dx}px, ${dy}px) rotate(8deg) scale(0.12)`, opacity: 0.4 },
    ],
    { duration: 420, fill: "forwards" },
  );
  // Resolves on cancel too, so a message never waits on its animation.
  await flight.finished.catch(() => undefined);
  note.remove();
  perkUp(character);
}
