import { useId } from "react";

import { type CrewMember, EVERYONE } from "~/components/overview/crew";
import { CrewSprite } from "~/components/overview/CrewSprite";
import { cn } from "~/lib/utils";
import type { ReactNode } from "react";

/**
 * Two Chiefs of Staff and the line between them. The other one stands in shadow until we know who
 * it is; when both are in, the line closes and both jump.
 */
export function MeetingStage(props: {
  readonly self: ReactNode;
  readonly them: CrewMember | undefined;
  readonly linked: boolean;
  /** Counts what was sent over; each one runs along the line once. */
  readonly sent: number;
  readonly colors: readonly [string, string];
}) {
  const gradient = useId();
  const stranger = EVERYONE[EVERYONE.length - 1];
  return (
    <div className="relative mx-auto flex w-full max-w-80 items-end justify-between pt-2">
      {props.self}
      <svg
        aria-hidden
        viewBox="0 0 120 48"
        className="mb-8 min-w-0 flex-1 overflow-visible"
        fill="none"
      >
        <defs>
          <linearGradient
            id={gradient}
            gradientUnits="userSpaceOnUse"
            x1="0"
            x2="120"
            y1="0"
            y2="0"
          >
            <stop stopColor={props.colors[0]} />
            <stop offset="1" stopColor={props.colors[1]} />
          </linearGradient>
        </defs>
        <path
          d="M4 36 Q60 0 116 36"
          className="stroke-border"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="1 7"
        />
        {props.linked ? (
          <path
            d="M4 36 Q60 0 116 36"
            pathLength={1}
            stroke={`url(#${gradient})`}
            strokeWidth="2.5"
            strokeLinecap="round"
            className="people-line"
          />
        ) : props.sent > 0 ? (
          <circle key={props.sent} r="4" fill={props.colors[0]} className="people-letter" />
        ) : null}
      </svg>
      <CrewSprite
        // Arriving is a change of person, so the figure starts over.
        key={props.them?.id ?? "stranger"}
        member={props.them ?? stranger}
        pose={props.linked ? "done" : "idle"}
        className={cn("size-28", props.them === undefined ? "people-shadow" : "people-arrive")}
      />
    </div>
  );
}
