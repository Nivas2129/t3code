import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { LearnRecall, LearnSubject } from "@t3tools/contracts/learn";
import { standing } from "@t3tools/shared/learnMemory";
import { Link } from "@tanstack/react-router";
import { part, plural, T, useGT, Var } from "gt-react";
import { ArchiveIcon, ArrowUpIcon, FolderCodeIcon, XIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import { useRef, useState } from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { SidebarInset } from "~/components/ui/sidebar";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useThreadActions } from "~/hooks/useThreadActions";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { textDirection } from "~/textDirection";

import { Constellation, NIGHT } from "./Constellation";
import { LearnerNotes } from "./LearnerNotes";
import { RecallRound } from "./RecallRound";
import { useDueRecalls, useLearnState, useStartSubject } from "./useLearn";

export function LearnPage() {
  const gt = useGT();
  const state = useLearnState();
  const due = useDueRecalls();
  const [round, setRound] = useState<ReadonlyArray<LearnRecall> | null>(null);
  const subjects = state?.subjects ?? [];
  return (
    <SidebarInset
      {...workspaceAreaProps("learn", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
        style={NIGHT}
      >
        <WorkspacePageHeader electron={isElectron}>
          <WorkspaceBreadcrumb ariaLabel={gt`Learn`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T context="page where the user is taught">Learn</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {state === null ? null : (
            <div className="ms-auto [-webkit-app-region:no-drag]">
              <LearnerNotes notes={state.notes} />
            </div>
          )}
        </WorkspacePageHeader>
        <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-y-auto">
          {round !== null ? (
            <RecallRound round={round} subjects={subjects} onClose={() => setRound(null)} />
          ) : (
            <div
              className={cn(
                "mx-auto flex w-full max-w-4xl flex-1 flex-col px-5 pb-16 max-sm:pt-8",
                subjects.length > 0 ? "pt-14" : "pt-32",
              )}
            >
              <AskField hasSubjects={subjects.length > 0} />
              {due.length > 0 ? (
                <div className="mt-10 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 motion-safe:animate-step-in">
                  <p className="text-sm">
                    {gt`${plural(
                      { due: due.length },
                      {
                        one: part`${{ due: due.length }} idea is about to fade`,
                        other: part`${{ due: due.length }} ideas are about to fade`,
                      },
                    )}`}
                  </p>
                  <Button size="sm" variant="outline" onClick={() => setRound(due)}>
                    {due.length === 1 ? <T>Go over it</T> : <T>Go over them</T>}
                  </Button>
                </div>
              ) : null}
              {subjects.length > 0 ? (
                <ul
                  className={cn(
                    "mt-12 grid grid-cols-1 gap-x-6 gap-y-10",
                    subjects.length > 1 && "sm:grid-cols-2",
                  )}
                >
                  {subjects.map((subject) => (
                    <Subject key={subject.threadId} subject={subject} />
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}

function AskField({ hasSubjects }: { readonly hasSubjects: boolean }) {
  const gt = useGT();
  const start = useStartSubject();
  const projects = useProjects().filter((project) => project.isScratch !== true);
  const environmentId = usePrimaryEnvironmentId();
  const own = projects.filter((project) => project.environmentId === environmentId);
  const field = useRef<HTMLTextAreaElement>(null);
  const [ask, setAsk] = useLocalStorage("t3code:learn-ask", "", Schema.String);
  const [projectId, setProjectId] = useState<ProjectId | null>(null);
  const [starting, setStarting] = useState(false);
  const project = own.find(({ id }) => id === projectId);
  const ready = ask.trim() !== "" && !starting;
  const starters = [
    gt`Dynamic programming: finding the state on my own`,
    gt`Build a KV cache, then continuous batching`,
    gt`Memory ordering, up to a lock-free queue`,
    gt`What Raft does when the network splits`,
    gt`Why the same loop can be ten times slower`,
    gt`Design a rate limiter for a million requests a second`,
  ];
  const begin = async () => {
    if (!ready) return;
    setStarting(true);
    const started = await start(ask.trim(), project?.id ?? null);
    setStarting(false);
    if (started) setAsk("");
  };
  return (
    <section className="mx-auto w-full max-w-2xl">
      <h2 className="text-center text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
        <T>What do you want to understand?</T>
      </h2>
      <form
        className="mt-7 [&_textarea]:resize-none rounded-2xl border border-input bg-white/5 p-2 transition-colors duration-200 focus-within:border-white/40"
        onSubmit={(event) => {
          event.preventDefault();
          void begin();
        }}
      >
        <Textarea
          ref={field}
          unstyled
          autoFocus
          rows={2}
          value={ask}
          disabled={starting}
          aria-label={gt`What do you want to understand?`}
          placeholder={gt`Anything: an idea, a paper, a piece of code, a bug you never understood`}
          onChange={(event) => setAsk(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void begin();
          }}
        />
        <div className="flex items-center gap-2">
          {project === undefined ? (
            own.length === 0 ? null : (
              <Menu>
                <MenuTrigger render={<Button size="sm" variant="ghost-muted" />}>
                  <FolderCodeIcon />
                  <T>From my own code</T>
                </MenuTrigger>
                <MenuPopup align="start">
                  {own.map((candidate) => (
                    <MenuItem key={candidate.id} onClick={() => setProjectId(candidate.id)}>
                      <ProjectFavicon project={candidate} className="size-4" />
                      <span dir="auto">{candidate.title}</span>
                    </MenuItem>
                  ))}
                </MenuPopup>
              </Menu>
            )
          ) : (
            <Button
              size="sm"
              variant="secondary"
              aria-label={gt`Don't use ${{ name: project.title }}`}
              onClick={() => setProjectId(null)}
            >
              <ProjectFavicon project={project} className="size-4" />
              <span dir="auto">{project.title}</span>
              <XIcon />
            </Button>
          )}
          <Button
            type="submit"
            size="icon"
            className="ms-auto"
            disabled={!ready}
            aria-label={gt`Start learning`}
          >
            {starting ? <Spinner /> : <ArrowUpIcon />}
          </Button>
        </div>
      </form>
      {ask === "" && !hasSubjects ? (
        <ul className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-2.5">
          {starters.map((starter) => (
            <li key={starter}>
              <button
                type="button"
                className="cursor-pointer rounded-sm text-sm text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={() => {
                  setAsk(starter);
                  field.current?.focus();
                }}
              >
                {starter}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Subject({ subject }: { readonly subject: LearnSubject }) {
  const gt = useGT();
  const now = Date.parse(useNowMinute());
  const environmentId = usePrimaryEnvironmentId();
  const { archiveThread } = useThreadActions();
  const lit = subject.ideas.filter((idea) => idea.memory !== null).length;
  const fading = subject.ideas.filter((idea) => standing(idea, now) === "fading").length;
  return (
    <li className="group/subject relative">
      <Link
        to="/learn/$threadId"
        params={{ threadId: subject.threadId }}
        className="block rounded-2xl p-5 outline-none transition-colors duration-200 hover:bg-white/4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {subject.ideas.length === 0 ? (
          <span className="grid h-36 place-items-center">
            <span aria-hidden className="size-1 rounded-full ring-1 ring-white/35" />
          </span>
        ) : (
          <Constellation ideas={subject.ideas} className="mx-3 h-36" />
        )}
        <h3 className="mt-5 truncate font-medium" dir={textDirection(subject.title)}>
          {subject.title}
        </h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {subject.ideas.length === 0 ? (
            <T>Finding out where you stand</T>
          ) : lit === subject.ideas.length && fading === 0 ? (
            <T>You know all of it</T>
          ) : (
            <T>
              <Var>{lit}</Var> of <Var>{subject.ideas.length}</Var> learned
            </T>
          )}
          {fading > 0 ? (
            <>
              {", "}
              <T>
                <Var>{fading}</Var> fading
              </T>
            </>
          ) : null}
        </p>
      </Link>
      <div className="absolute end-3 bottom-4 opacity-0 transition-opacity duration-150 group-focus-within/subject:opacity-100 group-hover/subject:opacity-100 pointer-coarse:opacity-100">
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={gt`Put ${{ title: subject.title }} away`}
          title={gt`Put away`}
          onClick={() => {
            if (environmentId !== null)
              void archiveThread(scopeThreadRef(environmentId, subject.threadId));
          }}
        >
          <ArchiveIcon />
        </Button>
      </div>
    </li>
  );
}
