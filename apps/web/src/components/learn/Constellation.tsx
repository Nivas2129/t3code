import type { LearnIdea } from "@t3tools/contracts/learn";
import { type LearnStanding, ideaOrder, standing, strength } from "@t3tools/shared/learnMemory";
import { msg, T, useMessages, Var } from "gt-react";
import type { CSSProperties } from "react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { cn } from "~/lib/utils";

/** Night at every hour and in every theme: a star can only be read against the dark. */
export const NIGHT = {
  colorScheme: "dark",
  "--background": "oklch(0.165 0.022 268)",
  "--foreground": "oklch(0.95 0.008 260)",
  "--contrast-foreground": "oklch(0.95 0.008 260)",
  "--contrast-muted-foreground": "oklch(0.72 0.02 262)",
  "--contrast-placeholder": "oklch(0.62 0.02 262)",
  "--contrast-icon-muted": "oklch(0.68 0.02 262)",
  "--contrast-accent": "oklch(1 0 0 / 0.08)",
  "--contrast-accent-foreground": "oklch(0.97 0.005 260)",
  "--contrast-border": "oklch(1 0 0 / 0.12)",
  "--contrast-input": "oklch(1 0 0 / 0.16)",
  "--contrast-ring": "oklch(0.8 0.08 255)",
  "--popover": "oklch(0.23 0.022 268)",
  "--contrast-popover-foreground": "oklch(0.95 0.008 260)",
  "--primary": "oklch(0.94 0.02 85)",
  "--primary-foreground": "oklch(0.2 0.02 268)",
  "--secondary": "oklch(1 0 0 / 0.1)",
  "--contrast-secondary-foreground": "oklch(0.95 0.008 260)",
  "--code-background": "oklch(1 0 0 / 0.06)",
  backgroundImage:
    "radial-gradient(120% 70% at 50% 115%, oklch(0.27 0.055 262) 0%, transparent 70%)",
} as CSSProperties;

/** Young stars burn warm white, old ones blue; one that goes out turns to ember. */
const STAR_COLOR = {
  new: "oklch(0.72 0.02 262)",
  fading: "oklch(0.78 0.13 55)",
  fresh: "oklch(0.96 0.03 90)",
  solid: "oklch(0.93 0.05 245)",
} satisfies Record<LearnStanding, string>;

const STANDING_LABEL = {
  new: msg("Not learned yet"),
  fading: msg("Fading: time to go over it"),
  fresh: msg("Learned"),
  solid: msg("Here to stay"),
} satisfies Record<LearnStanding, unknown>;

/** The same number between 0 and 1 for the same words, so that a sky never rearranges itself. */
function seeded(words: string): number {
  let hash = 2166136261;
  for (const letter of words) hash = Math.imul(hash ^ letter.codePointAt(0)!, 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822519);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

/** "tomorrow", "in 5 days". */
export function useInDays() {
  const locale = useFormattingLocale();
  return (at: string, now: number) =>
    new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
      Math.max(0, Math.round((Date.parse(at) - now) / 86_400_000)),
      "day",
    );
}

interface PlacedStar {
  readonly idea: LearnIdea;
  /** Percent of the box. */
  readonly x: number;
  readonly y: number;
}

/** What builds on something stands to its right. */
function placeStars(ideas: ReadonlyArray<LearnIdea>): ReadonlyArray<PlacedStar> {
  const placed = ideaOrder(ideas);
  const last = Math.max(1, ...placed.map(({ depth }) => depth));
  return placed.map(({ idea, depth }) => {
    const column = placed.filter((other) => other.depth === depth);
    const row = column.findIndex((other) => other.idea.id === idea.id);
    const wander = seeded(`${idea.id}y`) - 0.5;
    const y =
      column.length === 1
        ? // A chain sways rather than running along a ruler.
          50 + (depth % 2 === 0 ? -1 : 1) * 14 + wander * 30
        : ((row + 0.5) / column.length) * 100 + (wander * 50) / column.length;
    const x = (depth / last) * 100 + ((seeded(`${idea.id}x`) - 0.5) * 50) / (last + 1);
    return { idea, x: Math.min(98, Math.max(2, x)), y: Math.min(95, Math.max(5, y)) };
  });
}

function Star(props: {
  readonly star: PlacedStar;
  readonly now: number;
  readonly here: boolean;
  /** Says what it is when pointed at. */
  readonly named: boolean;
  /** Goes to where it is taught. */
  readonly onPick: (() => void) | undefined;
}) {
  const m = useMessages();
  const inDays = useInDays();
  const { idea, x, y } = props.star;
  const stands = standing(idea, props.now);
  const bright = strength(idea.memory, props.now);
  const lit = idea.memory !== null;
  const size = lit ? 4 + 3 * Math.min(1, idea.memory.days / 30) : 4;
  const color = STAR_COLOR[stands];
  const dot = (
    <span
      aria-hidden
      className={cn(
        "block rounded-full motion-safe:transition-[box-shadow,background-color,opacity] motion-safe:duration-1500",
        !lit && "ring-1 ring-white/35",
      )}
      style={{
        width: size,
        height: size,
        backgroundColor: lit ? color : "transparent",
        opacity: lit ? 0.35 + 0.65 * bright : 1,
        boxShadow: lit
          ? `0 0 ${6 + 12 * bright}px ${1 + 2.5 * bright}px color-mix(in oklab, ${color} ${Math.round(20 + 45 * bright)}%, transparent)`
          : undefined,
      }}
    />
  );
  const place = { left: `${x}%`, top: `${y}%` };
  const ring = props.here ? (
    <span aria-hidden className="absolute inset-1 rounded-full border border-white/60" />
  ) : null;
  if (!props.named)
    return (
      <span className="absolute grid size-7 -translate-1/2 place-items-center" style={place}>
        {ring}
        {dot}
      </span>
    );
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={`${idea.title}. ${m(STANDING_LABEL[stands])}`}
            aria-current={props.here ? "step" : undefined}
            onClick={props.onPick}
            className={cn(
              props.onPick === undefined ? "cursor-default" : "cursor-pointer",
              "absolute grid size-7 -translate-1/2 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            )}
            style={place}
          />
        }
      >
        {ring}
        {dot}
      </TooltipTrigger>
      <TooltipPopup className="max-w-64">
        <span className="font-medium">{idea.title}</span>
        {idea.why === "" ? null : <span className="mt-0.5 block">{idea.why}</span>}
        <span className="mt-1 block text-muted-foreground">
          {m(STANDING_LABEL[stands])}
          {idea.memory !== null && stands !== "fading" ? (
            <>
              {". "}
              <T>
                Asked again <Var>{inDays(idea.memory.dueAt, props.now)}</Var>
              </T>
            </>
          ) : null}
        </span>
      </TooltipPopup>
    </Tooltip>
  );
}

/** The ideas of a subject and what builds on what, as bright as the learner still has them. */
export function Constellation(props: {
  readonly ideas: ReadonlyArray<LearnIdea>;
  readonly here?: string | null;
  readonly named?: boolean;
  /** What a star does when chosen, for those that can be. */
  readonly onPick?: (ideaId: string) => (() => void) | undefined;
  readonly className?: string;
}) {
  const now = Date.parse(useNowMinute());
  const stars = placeStars(props.ideas);
  const byId = new Map(stars.map((star) => [star.idea.id, star]));
  return (
    <div className={cn("relative", props.className)}>
      <svg
        aria-hidden
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible"
      >
        {stars.flatMap((star) =>
          star.idea.after.flatMap((id) => {
            const from = byId.get(id);
            if (from === undefined) return [];
            const both = Math.min(strength(star.idea.memory, now), strength(from.idea.memory, now));
            return [
              <line
                key={`${id}>${star.idea.id}`}
                x1={from.x}
                y1={from.y}
                x2={star.x}
                y2={star.y}
                vectorEffect="non-scaling-stroke"
                stroke="currentColor"
                className="text-white motion-safe:transition-[stroke-opacity] motion-safe:duration-1500"
                strokeOpacity={0.12 + 0.34 * both}
              />,
            ];
          }),
        )}
      </svg>
      {stars.map((star) => (
        <Star
          key={star.idea.id}
          star={star}
          now={now}
          here={star.idea.id === props.here}
          named={props.named ?? false}
          onPick={props.onPick?.(star.idea.id)}
        />
      ))}
    </div>
  );
}
