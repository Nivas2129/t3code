import { ALLY_SENDER_PREFIX, findAlly } from "@t3tools/contracts/ally";
import type { OrchestrationV2LinkedSender } from "@t3tools/contracts/orchestrationV2";
import { Link } from "@tanstack/react-router";
import { T, Var } from "gt-react";
import { ChevronRightIcon } from "lucide-react";

import { crewById } from "~/components/overview/crew";
import { CrewFace } from "~/components/overview/CrewSprite";

import { PersonWords } from "./PersonWords";
import { peopleIn, usePeople } from "./usePeople";

/** Someone else's message where the chief got it, on their side of the conversation. */
export function PersonMessageRow(props: {
  readonly sender: OrchestrationV2LinkedSender;
  readonly text: string;
}) {
  const id = props.sender.environmentId.slice(ALLY_SENDER_PREFIX.length);
  const person = findAlly(peopleIn(usePeople()), id);
  const member = crewById(person?.character);
  // The id of a message to the chief ends in the id of the message it carries.
  const byChief =
    person?.messages.find((message) => props.sender.threadId?.endsWith(`:${message.id}`))
      ?.author === "chief";
  const name = person?.name ?? props.sender.title ?? "";
  return (
    <div className="flex max-w-[85%] items-start gap-2.5" data-user-message-attribution="person">
      {member ? <CrewFace member={member} lit className="m-0 size-8" /> : null}
      <div className="min-w-0 rounded-2xl rounded-tl-md border border-border bg-card px-3.5 py-2 text-card-foreground">
        <h3 className="mb-0.5 text-sm font-medium">
          {person === undefined ? (
            name
          ) : (
            <Link
              to="/people/$allyId"
              params={{ allyId: person.id }}
              className="group/open inline-flex items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {byChief ? (
                <T>
                  From <Var>{name}</Var>'s Chief of Staff
                </T>
              ) : (
                <T>
                  From <Var>{name}</Var>
                </T>
              )}
              <ChevronRightIcon
                aria-hidden
                className="size-3.5 text-muted-foreground transition-transform duration-150 group-hover/open:translate-x-0.5"
              />
            </Link>
          )}
        </h3>
        <div data-thread-find-text="true">
          <PersonWords text={props.text} />
        </div>
      </div>
    </div>
  );
}
