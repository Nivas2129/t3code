import { T, useGT, Var } from "gt-react";
import { useRef, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useStableCallback } from "~/hooks/useStableCallback";

import {
  bringToFront,
  foldAway,
  isFolded,
  sendToBack,
  stackOrder,
  type StackEntry,
  unfold,
  useCardStack,
} from "./stackOrder";
import type { CrewMember } from "./crew";
import { CrewFace } from "./CrewSprite";
import { TaskCardStack } from "./TaskCard";

export interface StackedCard extends StackEntry {
  readonly title: string;
  readonly member: CrewMember | undefined;
  readonly content: ReactNode;
}

const EDGES = 2;

/** In full, as Tailwind finds class names by reading the source. */
const WAY_OUT = {
  off: "task-card-out-off",
  back: "task-card-out-back",
  fold: "task-card-out-fold",
};

/** The card on its way out, as a picture: what it was about is already dealt with. */
function playOut(card: HTMLElement, stage: HTMLElement, how: () => keyof typeof WAY_OUT) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const from = card.getBoundingClientRect();
  const below = stage.getBoundingClientRect().bottom - from.bottom;
  const picture = card.cloneNode(true);
  queueMicrotask(() => {
    // Still there: React only let go of it for a moment.
    if (card.isConnected || !stage.isConnected) return;
    const layer = document.createElement("div");
    layer.className = `task-card-out ${WAY_OUT[how()]}`;
    layer.style.bottom = `${below}px`;
    layer.append(picture);
    layer.addEventListener("animationend", (event) => {
      if (event.target === layer) layer.remove();
    });
    stage.append(layer);
  });
}

/**
 * Everything that waits for the user, one card behind the other. The top one stays until they have
 * dealt with it; the characters of the next ones look over its edge.
 */
export function CardStack(props: { readonly cards: ReadonlyArray<StackedCard> }) {
  const gt = useGT();
  const putOff = useCardStack();
  const stage = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  const cards = stackOrder(props.cards, putOff);
  const folded = isFolded(cards, putOff.folded);
  const howOut = useStableCallback((id: string) =>
    !cards.some((card) => card.id === id) ? "off" : folded ? "fold" : "back",
  );
  const [top, ...rest] = folded ? [] : cards;
  const topId = top?.id;
  const ref = (card: HTMLElement) => {
    if (hadFocus.current) card.focus({ preventScroll: true });
    hadFocus.current = false;
    return () => {
      // Whoever works through the stack from the keyboard stays on it.
      hadFocus.current = card.contains(document.activeElement);
      if (stage.current !== null && topId !== undefined)
        playOut(card, stage.current, () => howOut(topId));
    };
  };
  const edges = rest.slice(0, EDGES);
  return (
    <>
      <p className="sr-only" role="status">
        {cards.length === 0 ? null : (
          <T>
            <Var>{cards.length}</Var> waiting for you
          </T>
        )}
      </p>
      {top !== undefined ? (
        <div
          className="group/stack relative"
          style={{ marginTop: edges.length === 0 ? 0 : 16 + edges.length * 10 }}
        >
          {edges.map((card, index) => (
            <div
              key={card.id}
              className="task-card-edge motion-safe:animate-step-in"
              style={
                {
                  "--depth": index + 1,
                  "--crew": card.member?.color ?? "var(--border)",
                  zIndex: EDGES - index,
                } as React.CSSProperties
              }
            >
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={gt`Show ${{ title: card.title }}`}
                      className="task-card-head group/crew cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      onClick={() => bringToFront(card)}
                    />
                  }
                >
                  {card.member === undefined ? (
                    <span className="block size-9 rounded-full bg-muted" />
                  ) : (
                    <CrewFace member={card.member} lit className="m-0 size-9" />
                  )}
                </TooltipTrigger>
                <TooltipPopup side="top">{card.title}</TooltipPopup>
              </Tooltip>
            </div>
          ))}
          <div key={top.id} className="task-card-in relative z-10">
            <TaskCardStack
              value={{
                ref,
                count: cards.length,
                onLater: () => sendToBack(top),
                onFold: () => foldAway(cards),
              }}
            >
              {top.content}
            </TaskCardStack>
          </div>
        </div>
      ) : cards.length > 0 ? (
        <span className="self-center motion-safe:animate-step-in">
          <Button size="sm-pill" variant="outline" onClick={unfold}>
            <span aria-hidden className="flex -space-x-1.5 rtl:space-x-reverse">
              {cards
                .slice(0, 3)
                .map(({ id, member }) =>
                  member === undefined ? null : (
                    <CrewFace key={id} member={member} lit className="m-0 size-5" />
                  ),
                )}
            </span>
            <T>
              <Var>{cards.length}</Var> waiting for you
            </T>
          </Button>
        </span>
      ) : null}
      <div ref={stage} data-card-stage aria-hidden inert className="absolute inset-x-0 bottom-0" />
    </>
  );
}
