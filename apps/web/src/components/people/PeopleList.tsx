import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { Link } from "@tanstack/react-router";
import { T, useMessages, Var } from "gt-react";

import { crewById } from "~/components/overview/crew";
import { CrewSprite } from "~/components/overview/CrewSprite";
import { useNowMinute } from "~/hooks/useNowMinute";
import { plainReply } from "~/hooks/useRunReply";
import { textDirection } from "~/textDirection";

import { peopleIn, usePeople, needsUser } from "./usePeople";

/** Everyone the user is linked with and the last thing said, whoever has news first. */
export function PeopleList() {
  const m = useMessages();
  useNowMinute();
  const people = peopleIn(usePeople()).toSorted(
    (left, right) => needsUser(right).length - needsUser(left).length,
  );
  if (people.length === 0)
    return (
      <p className="mt-2 max-w-[60ch] text-sm text-muted-foreground">
        <T>
          Link with someone who has this app and your Chief of Staff can ask theirs, so neither of
          you has to pass messages along.
        </T>
      </p>
    );
  return (
    <ul className="flex flex-col">
      {people.map((person) => {
        const waiting = needsUser(person).length;
        const last = person.messages.findLast(({ state }) => state !== "held");
        return (
          <li key={person.id} className="border-b border-border last:border-b-0">
            <Link
              to="/people/$allyId"
              params={{ allyId: person.id }}
              className="group/crew flex items-center gap-4 rounded-lg py-2 pe-2 outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <CrewSprite
                member={crewById(person.character)}
                pose={waiting > 0 ? "needs" : person.status === "connected" ? "idle" : "asleep"}
                className="size-14"
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-sm font-medium">{person.name}</span>
                <span
                  className="truncate text-sm text-muted-foreground"
                  dir={last ? textDirection(last.text) : undefined}
                >
                  {person.status === "joining" ? (
                    <T>Waiting for their app to answer</T>
                  ) : person.status === "ended" && person.connectedAt === null ? (
                    <T>The invite was no longer good</T>
                  ) : person.status === "ended" ? (
                    <T>Ended the link</T>
                  ) : last === undefined ? (
                    <T>Linked. Nothing said yet</T>
                  ) : (
                    plainReply(last.text)
                  )}
                </span>
              </span>
              {waiting > 0 ? (
                <span className="shrink-0 text-sm text-warning-foreground tabular-nums">
                  <T>
                    <Var>{waiting}</Var> waiting for you
                  </T>
                </span>
              ) : last === undefined ? null : (
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {formatRelativeTimeLabel(last.createdAt, m)}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
