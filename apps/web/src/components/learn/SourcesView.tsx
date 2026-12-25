import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { LearnIdea, LearnReading, LearnSource } from "@t3tools/contracts/learn";
import { msg, T, useGT, useMessages } from "gt-react";
import { ArrowUpIcon, ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { useThreadShell } from "~/state/entities";
import { textDirection } from "~/textDirection";

import { teacherState, useLearnActions } from "./useLearn";

const KIND = {
  paper: msg("Paper"),
  blog: msg("Blog post"),
  docs: msg("Documentation"),
  talk: msg("Talk"),
  code: msg("Source code"),
  book: msg("Book"),
} satisfies Record<LearnSource["kind"], unknown>;

function Source({ source, idea }: { readonly source: LearnSource; readonly idea: string | null }) {
  const m = useMessages();
  return (
    <li className="motion-safe:animate-step-in">
      <p className="text-sm text-muted-foreground" dir="auto">
        {[m(KIND[source.kind]), source.year, source.by].filter(Boolean).join(" · ")}
      </p>
      <h3 className="mt-1 text-lg font-semibold tracking-tight text-balance">
        <a
          href={source.url}
          target="_blank"
          rel="noreferrer"
          dir={textDirection(source.title)}
          className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {source.title}
          <ArrowUpRightIcon aria-hidden className="ms-1 inline size-4 text-muted-foreground" />
        </a>
      </h3>
      <ChatMarkdown math text={source.gist} cwd={undefined} className="mt-1.5 text-base" />
      <ul className="mt-3 flex flex-col gap-2 border-s border-border ps-4">
        {source.points.map((point) => (
          <li key={point}>
            <ChatMarkdown math text={point} cwd={undefined} className="text-sm" />
          </li>
        ))}
      </ul>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">
          <T>Read yourself</T>
        </dt>
        <dd dir="auto">{source.part}</dd>
        {idea === null ? null : (
          <>
            <dt className="text-muted-foreground">
              <T>Helps with</T>
            </dt>
            <dd dir="auto">{idea}</dd>
          </>
        )}
      </dl>
    </li>
  );
}

/** The papers and posts that were read for a subject, and what they say. */
export function SourcesView(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly reading: LearnReading;
  readonly ideas: ReadonlyArray<LearnIdea>;
}) {
  const gt = useGT();
  const { environmentId, reading, threadId } = props;
  const { digest, readerId, sources } = reading;
  const reader = useThreadShell(readerId === null ? null : scopeThreadRef(environmentId, readerId));
  const state = reader === null ? "idle" : teacherState(reader);
  const { research } = useLearnActions();
  const [wish, setWish] = useState("");
  const [asking, setAsking] = useState(false);
  const look = async (ask: string) => {
    setAsking(true);
    const asked = await research({ threadId, ...(ask === "" ? {} : { ask }) });
    setAsking(false);
    if (asked !== null) setWish("");
  };
  const busy = asking || state === "working";
  return (
    <div className="flex flex-1 flex-col motion-safe:animate-step-in">
      {busy ? (
        <p
          role="status"
          className={
            sources.length === 0
              ? "m-auto flex items-center gap-2.5 text-sm text-muted-foreground"
              : "mb-8 flex items-center gap-2.5 text-sm text-muted-foreground"
          }
        >
          <Spinner />
          {sources.length === 0 ? (
            <T>Looking for the best papers and posts. The first arrive in a few minutes.</T>
          ) : (
            <T>Still reading</T>
          )}
        </p>
      ) : null}
      {digest === "" ? null : (
        <section className="mb-12">
          <h2 className="text-2xl font-semibold tracking-tight">
            <T>What they say together</T>
          </h2>
          <ChatMarkdown math text={digest} cwd={undefined} className="mt-4 text-base" />
        </section>
      )}
      {sources.length > 0 ? (
        <ol className="flex flex-col gap-12">
          {sources.map((source) => (
            <Source
              key={source.id}
              source={source}
              idea={props.ideas.find(({ id }) => id === source.ideaId)?.title ?? null}
            />
          ))}
        </ol>
      ) : busy ? null : (
        <div className="m-auto flex max-w-sm flex-col items-center gap-4 text-center">
          <p className="text-sm text-balance text-muted-foreground">
            <T>
              The best papers and engineering posts on this subject, read for you, with what is
              worth knowing from each.
            </T>
          </p>
          <Button onClick={() => void look("")}>
            <T>Find and read them</T>
          </Button>
        </div>
      )}
      {busy || sources.length === 0 ? null : (
        <form
          className="mt-14 flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (wish.trim() !== "") void look(wish.trim());
          }}
        >
          <Input
            value={wish}
            maxLength={1_000}
            placeholder={gt`Find more: how others solved it, a newer paper, the other side`}
            aria-label={gt`Find more sources`}
            onChange={(event) => setWish(event.target.value)}
          />
          <Button
            type="submit"
            size="icon"
            aria-label={gt`Find more sources`}
            disabled={wish.trim() === ""}
          >
            <ArrowUpIcon />
          </Button>
        </form>
      )}
      {state === "stuck" ? (
        <p role="status" className="mt-6 text-sm text-warning-foreground">
          <T>The reader is stuck. Ask it for more, and it tries again.</T>
        </p>
      ) : null}
    </div>
  );
}
