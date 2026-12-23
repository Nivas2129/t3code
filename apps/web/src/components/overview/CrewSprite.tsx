import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { cn } from "~/lib/utils";

import { type CrewMember, type CrewPose, POSE_COLUMN } from "./crew";

const POSE_CLASS = {
  idle: "group-hover/crew:crew-pose-replay",
  working: "crew-pose-working",
  needs: "crew-pose-needs group-hover/crew:crew-pose-replay",
  done: "crew-pose-done group-hover/crew:crew-pose-replay",
  asleep: "crew-pose-asleep",
} satisfies Record<CrewPose, string>;

/** Poses that keep moving, only while on screen. */
const REPEATS: Partial<Record<CrewPose, true>> = { working: true, asleep: true };

/** One character in one pose. Its feet stand on the bottom edge of the box. */
export function CrewSprite(props: {
  readonly member: CrewMember | undefined;
  readonly pose: CrewPose;
  /** Names the sprite to `useCrewHop`, which moves it when it changes place. */
  readonly hopId?: string;
  readonly className?: string;
}) {
  if (props.member === undefined) return null;
  return (
    <span
      // A new pose starts its own motion from the first frame.
      key={props.pose}
      ref={REPEATS[props.pose] ? observeVisibleAnimation : undefined}
      aria-hidden
      data-crew={props.hopId}
      className={cn(
        "crew-sprite block shrink-0 select-none",
        POSE_CLASS[props.pose],
        props.className,
      )}
      style={{
        backgroundImage: `url("${props.member.sheet}")`,
        backgroundPositionX: `${POSE_COLUMN[props.pose] * 25}%`,
      }}
    />
  );
}

/**
 * A character's face, for places too small for the whole figure. It takes a 16px icon's room
 * unless `className` sizes it, and `lit` puts it on its own color.
 */
export function CrewFace(props: {
  readonly member: CrewMember;
  readonly lit?: boolean;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "crew-face pointer-events-none -m-1 block size-6 shrink-0 rounded-full bg-sidebar-foreground/12 group-hover/crew:crew-pose-replay",
        props.className,
      )}
      style={{
        backgroundImage: `url("${props.member.sheet}")`,
        ...(props.lit
          ? { backgroundColor: `color-mix(in oklab, ${props.member.color} 55%, var(--sidebar))` }
          : {}),
      }}
    />
  );
}
