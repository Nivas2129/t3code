import { Link } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { ArrowUpIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { crewById } from "~/components/overview/crew";
import { CrewFace } from "~/components/overview/CrewSprite";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

import { HeldActions } from "./HeldActions";
import { PersonWords } from "./PersonWords";
import { heldFor, type Person, usePersonActions, waitingFrom } from "./usePeople";
import { WaitingActions } from "./WaitingActions";

/** What a person wrote, above the composer, to be dealt with from any conversation. */
export function PersonCard(props: { readonly person: Person; readonly onSetAside: () => void }) {
  const gt = useGT();
  const { person } = props;
  const { send } = usePersonActions();
  const [words, setWords] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const member = crewById(person.character);
  const waiting = waitingFrom(person);
  const [held] = heldFor(person);
  if (waiting.length === 0 && held !== undefined)
    return (
      <section
        aria-label={gt`Your Chief of Staff wants to write to ${{ name: person.name }}`}
        className="rounded-2xl border border-border bg-card p-3 text-card-foreground shadow-lg/5 motion-safe:animate-step-in"
      >
        <header className="flex min-w-0 items-center gap-2 text-sm font-medium">
          {member ? <CrewFace member={member} lit className="m-0 size-7" /> : null}
          <span className="min-w-0 truncate">
            <T>
              Your Chief of Staff wants to write to <Var>{person.name}</Var>
            </T>
          </span>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            className="ms-auto"
            aria-label={gt`Not now`}
            title={gt`Not now`}
            onClick={props.onSetAside}
          >
            <XIcon />
          </Button>
        </header>
        <div className="mt-2 mb-3 max-h-64 max-w-[72ch] overflow-y-auto">
          <PersonWords text={held.text} />
        </div>
        <HeldActions key={held.id} person={person} message={held} />
      </section>
    );
  const note = waiting.findLast((message) => message.note !== null)?.note;
  const byChief = waiting.every(({ author }) => author === "chief");
  const reply = async () => {
    const text = (words ?? "").trim();
    if (sending || text === "") return;
    setSending(true);
    // Everything shown here is answered by it, so the card goes with the message.
    const sent = await send({ allyId: person.id, text, replyTo: waiting.at(-1)?.id });
    setSending(false);
    if (sent !== null) setWords(null);
  };
  return (
    <section
      aria-label={gt`${{ name: person.name }} wrote to you`}
      className="rounded-2xl border border-border bg-card p-3 text-card-foreground shadow-lg/5 motion-safe:animate-step-in"
    >
      <header className="flex min-w-0 items-center gap-2 text-sm">
        {member ? <CrewFace member={member} lit className="m-0 size-7" /> : null}
        <Link
          to="/people/$allyId"
          params={{ allyId: person.id }}
          className="group/open flex min-w-0 items-center gap-1.5 rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="min-w-0 truncate">
            {byChief ? (
              <T>
                <Var>{person.name}</Var>'s Chief of Staff
              </T>
            ) : (
              person.name
            )}
          </span>
          <ChevronRightIcon
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-hover/open:translate-x-0.5"
          />
        </Link>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          className="ms-auto"
          aria-label={gt`Not now`}
          title={gt`Not now`}
          onClick={props.onSetAside}
        >
          <XIcon />
        </Button>
      </header>
      <div className="mt-2 max-h-64 max-w-[72ch] space-y-2 overflow-y-auto">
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
      <div className="mt-3">
        {words === null ? (
          <WaitingActions person={person} onReply={() => setWords("")} />
        ) : (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              void reply();
            }}
          >
            <Input
              size="sm"
              autoFocus
              aria-label={gt`Your answer`}
              placeholder={gt`Write to ${{ name: person.name }}`}
              value={words}
              onChange={(event) => setWords(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape") return;
                event.stopPropagation();
                setWords(null);
              }}
            />
            <Button
              type="submit"
              size="icon-sm"
              aria-label={gt`Send answer`}
              disabled={sending || words.trim() === ""}
            >
              <ArrowUpIcon />
            </Button>
          </form>
        )}
      </div>
    </section>
  );
}
