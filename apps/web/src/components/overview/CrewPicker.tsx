import { T, useGT } from "gt-react";

import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { cn } from "~/lib/utils";

import { type CrewMember, type CrewPose, LEAD_CREW } from "./crew";
import { CrewSprite } from "./CrewSprite";

export function CastGrid(props: {
  readonly cast: ReadonlyArray<CrewMember>;
  readonly selectedId: string | undefined;
  readonly onPick: (id: string) => void;
}) {
  return (
    <div className="grid grid-cols-4 gap-1 sm:grid-cols-6">
      {props.cast.map((member) => {
        const selected = member.id === props.selectedId;
        return (
          <button
            key={member.id}
            type="button"
            aria-pressed={selected}
            onClick={() => props.onPick(member.id)}
            className="group/crew flex cursor-pointer flex-col items-center gap-1.5 rounded-lg px-2 pt-1 pb-1.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-accent"
          >
            <CrewSprite
              member={member}
              pose={selected ? "done" : "idle"}
              className="size-14 transition-[scale] duration-200 ease-out group-hover/crew:scale-108"
            />
            <span className={cn("text-xs", selected ? "text-foreground" : "text-muted-foreground")}>
              {member.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A project's character; a click offers the rest of the cast. */
export function CrewPicker(props: {
  readonly member: CrewMember;
  readonly pose: CrewPose;
  readonly projectTitle: string;
  readonly hopId: string;
  /** The character is at the bar; its place stays free. */
  readonly away: boolean;
  readonly spriteClassName: string;
  readonly onPick: (id: string) => void;
}) {
  const gt = useGT();
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={gt`${{ character: props.member.name }} leads ${{ project: props.projectTitle }}. Choose someone else`}
            className="group/crew cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
      >
        <CrewSprite
          member={props.member}
          pose={props.pose}
          {...(props.away ? {} : { hopId: props.hopId })}
          className={cn(props.spriteClassName, props.away && "invisible")}
        />
      </PopoverTrigger>
      <PopoverPopup side="right" align="start">
        <p className="mb-2 text-sm font-medium">
          <T>Who leads this project?</T>
        </p>
        <CastGrid cast={LEAD_CREW} selectedId={props.member.id} onPick={props.onPick} />
      </PopoverPopup>
    </Popover>
  );
}
