import { Link } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { useState } from "react";

import { crewById } from "~/components/overview/crew";
import { ReplyField, TaskCard, TaskCardArrow, taskCardTitle } from "~/components/overview/TaskCard";

import { HeldActions } from "./HeldActions";
import { PersonWords } from "./PersonWords";
import { heldFor, type Person, usePersonActions, waitingFrom } from "./usePeople";
import { WaitingActions } from "./WaitingActions";

/** What a person wrote, above the composer, to be dealt with from any conversation. */
export function PersonCard(props: { readonly person: Person; readonly since: string }) {
  const gt = useGT();
  const { person } = props;
  const { send } = usePersonActions();
  const [writing, setWriting] = useState(false);
  const waiting = waitingFrom(person);
  const [held] = heldFor(person);
  const shared = { member: crewById(person.character), needsUser: true, since: props.since };
  if (waiting.length === 0 && held !== undefined)
    return (
      <TaskCard
        {...shared}
        label={gt`Your Chief of Staff wants to write to ${{ name: person.name }}`}
        title={
          <span className={taskCardTitle}>
            <T>
              Your Chief of Staff wants to write to <Var>{person.name}</Var>
            </T>
          </span>
        }
        actions={<HeldActions key={held.id} person={person} message={held} />}
      >
        <PersonWords text={held.text} />
      </TaskCard>
    );
  const note = waiting.findLast((message) => message.note !== null)?.note;
  const byChief = waiting.every(({ author }) => author === "chief");
  return (
    <TaskCard
      {...shared}
      label={gt`${{ name: person.name }} wrote to you`}
      title={
        <Link to="/people/$allyId" params={{ allyId: person.id }} className={taskCardTitle}>
          {byChief ? (
            <T>
              <Var>{person.name}</Var>'s Chief of Staff
            </T>
          ) : (
            person.name
          )}
          <TaskCardArrow />
        </Link>
      }
      actions={
        writing ? (
          <ReplyField
            autoFocus
            placeholder={gt`Write to ${{ name: person.name }}`}
            // Everything shown here is answered by it, so the card goes with the message.
            onSend={async (text) =>
              (await send({ allyId: person.id, text, replyTo: waiting.at(-1)?.id })) !== null
            }
            onCancel={() => setWriting(false)}
          />
        ) : (
          <WaitingActions person={person} onReply={() => setWriting(true)} />
        )
      }
    >
      <div className="max-w-[72ch] space-y-2">
        {waiting.map((message) => (
          <PersonWords key={message.id} text={message.text} />
        ))}
      </div>
      {note ? (
        <p className="mt-2 max-w-[60ch] text-xs text-pretty text-muted-foreground">
          <T>
            Left to you: <Var>{note}</Var>
          </T>
        </p>
      ) : null}
    </TaskCard>
  );
}
