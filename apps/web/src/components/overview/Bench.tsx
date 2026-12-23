import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import type { CrewStation } from "@t3tools/client-runtime/state/crew-floor";
import { T, useGT, useMessages, Var } from "gt-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

import type { CrewMember } from "./crew";
import { CrewSprite } from "./CrewSprite";

export const stationId = ({ project }: CrewStation) => `${project.environmentId}:${project.id}`;

/** Projects with nothing going on, asleep on a shelf. Pointing at one wakes it. */
export function Bench(props: {
  readonly stations: ReadonlyArray<CrewStation>;
  readonly crew: ReadonlyMap<string, CrewMember>;
  readonly awayId?: string | null;
  /** How many stand there before the rest is asked for. */
  readonly limit?: number;
  readonly onOpen: (station: CrewStation) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [all, setAll] = useState(false);
  const shown = all ? props.stations : props.stations.slice(0, props.limit ?? 18);
  const hidden = props.stations.length - shown.length;
  return (
    <>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-y-5 overflow-x-clip">
        {shown.map((station) => {
          const { project, lastActiveAt } = station;
          const member = props.crew.get(project.id);
          const id = stationId(station);
          return (
            <li key={id} className="group/bench min-w-0">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={() => props.onOpen(station)}
                      className="group/crew flex w-full min-w-0 cursor-pointer flex-col items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    />
                  }
                >
                  <span className="relative flex w-full justify-center border-b border-border transition-colors duration-200 before:absolute before:start-full before:top-full before:hidden before:h-px before:w-screen before:bg-border group-hover/crew:border-foreground/40 group-last/bench:before:block">
                    {id === props.awayId ? (
                      <span className="size-16" />
                    ) : (
                      <>
                        <span className="group-hover/crew:hidden group-focus-visible/crew:hidden">
                          <CrewSprite
                            member={member}
                            pose="asleep"
                            hopId={id}
                            className="size-16 opacity-80"
                          />
                        </span>
                        <span className="hidden group-hover/crew:block group-focus-visible/crew:block">
                          <CrewSprite
                            member={member}
                            pose="idle"
                            className="crew-pose-replay size-16"
                          />
                        </span>
                      </>
                    )}
                  </span>
                  <span className="mt-1.5 max-w-full truncate px-1 text-xs text-muted-foreground group-hover/crew:text-foreground">
                    {project.title}
                  </span>
                </TooltipTrigger>
                <TooltipPopup>
                  {lastActiveAt === null
                    ? gt`Nothing has run here yet`
                    : gt`Last active ${{ when: formatRelativeTimeLabel(lastActiveAt, m) }}`}
                </TooltipPopup>
              </Tooltip>
            </li>
          );
        })}
      </ul>
      {hidden > 0 ? (
        <div className="mt-3">
          <Button size="xs" variant="ghost-muted" onClick={() => setAll(true)}>
            <T>
              Show <Var>{hidden}</Var> more
            </T>
          </Button>
        </div>
      ) : null}
    </>
  );
}
