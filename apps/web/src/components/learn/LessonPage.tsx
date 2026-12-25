import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { LearnBoard, LearnStep } from "@t3tools/contracts/learn";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { MessageCircleQuestionIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import { useRef, useState } from "react";

import { CrewSprite } from "~/components/overview/CrewSprite";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
} from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useThreadShell } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";

import { Constellation, NIGHT } from "./Constellation";
import { SourcesView } from "./SourcesView";
import { StepView } from "./StepView";
import { TeacherChat } from "./TeacherChat";
import { TEACHER, teacherState, type TeacherState, useLearnBoard, useLearnState } from "./useLearn";

const Drafts = Schema.Record(Schema.String, Schema.String);
const NO_DRAFTS: typeof Drafts.Type = {};

export function LessonPage({ threadId }: { readonly threadId: ThreadId }) {
  const environmentId = usePrimaryEnvironmentId();
  return environmentId === null ? null : (
    <Lesson threadId={threadId} environmentId={environmentId} />
  );
}

function Lesson(props: { readonly threadId: ThreadId; readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const { environmentId, threadId } = props;
  const threadRef = scopeThreadRef(environmentId, threadId);
  const thread = useThreadShell(threadRef);
  const subject = useLearnState()?.subjects.find((candidate) => candidate.threadId === threadId);
  const board = useLearnBoard(environmentId, threadId);
  const [chatOpen, setChatOpen] = useState(false);
  const [view, setView] = useState<"lesson" | "sources">("lesson");
  /** The step the learner stays at. Without one the newest is shown. */
  const [held, setHeld] = useState<string | null>(null);
  const steps = board?.steps ?? [];
  const newest = steps.at(-1);
  const step = steps.find(({ id }) => id === held) ?? newest;
  const ideaOf = (id: string | null) => subject?.ideas.find((idea) => idea.id === id);
  const [drafts, setDrafts] = useLocalStorage(`t3code:learn-code:${threadId}`, NO_DRAFTS, Drafts);
  const codeOf = (of: LearnStep | undefined) =>
    of?.ask.kind === "code" ? (drafts[of.id] ?? of.ask.starter) : undefined;
  const scroller = useRef<HTMLDivElement>(null);
  const turnTo = (id: string | null) => {
    setHeld(id);
    setView("lesson");
    scroller.current?.scrollTo({ top: 0 });
  };
  const teacher = thread === null ? "idle" : teacherState(thread);
  const title = subject?.title ?? thread?.title ?? "";
  return (
    <SidebarInset
      {...workspaceAreaProps("lesson", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="@container flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <div className="shrink-0 bg-background text-foreground" style={NIGHT}>
          <WorkspacePageHeader electron={isElectron}>
            <WorkspaceBreadcrumb ariaLabel={gt`Learn`}>
              <WorkspaceBreadcrumbItem>
                <Link
                  to="/learn"
                  className="rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <T context="page where the user is taught">Learn</T>
                </Link>
              </WorkspaceBreadcrumbItem>
              <WorkspaceBreadcrumbSeparator />
              <WorkspaceBreadcrumbItem current>
                <h1 className="truncate" dir={textDirection(title)}>
                  {title}
                </h1>
              </WorkspaceBreadcrumbItem>
            </WorkspaceBreadcrumb>
            <div className="ms-auto flex items-center gap-2 [-webkit-app-region:no-drag]">
              <ToggleGroup
                aria-label={gt`What to show`}
                value={[view]}
                onValueChange={([next]) => {
                  if (next !== "lesson" && next !== "sources") return;
                  setView(next);
                  setChatOpen(false);
                  scroller.current?.scrollTo({ top: 0 });
                }}
              >
                <Toggle value="lesson">
                  <T context="the steps a learner goes through">Lesson</T>
                </Toggle>
                <Toggle value="sources">
                  <T context="papers and posts on a subject">Sources</T>
                  {board === null || board.reading.sources.length === 0 ? null : (
                    <span className="text-muted-foreground tabular-nums">
                      {board.reading.sources.length}
                    </span>
                  )}
                </Toggle>
              </ToggleGroup>
              <Button
                size="xs"
                variant="ghost-muted"
                className="@4xl:hidden"
                aria-pressed={chatOpen}
                onClick={() => setChatOpen(!chatOpen)}
              >
                <MessageCircleQuestionIcon />
                {chatOpen ? <T>Back to the board</T> : <T>Ask</T>}
              </Button>
            </div>
          </WorkspacePageHeader>
          {subject === undefined || subject.ideas.length === 0 ? null : (
            <div className="mx-auto max-w-5xl px-10 pt-2 pb-6">
              <Constellation
                named
                ideas={subject.ideas}
                here={step?.ideaId ?? null}
                onPick={(id) => {
                  const about = steps.filter(({ ideaId }) => ideaId === id);
                  const first = about.find(({ ask }) => ask.kind === "read") ?? about[0];
                  return first === undefined
                    ? undefined
                    : () => turnTo(first.id === newest?.id ? null : first.id);
                }}
                className="h-20"
              />
            </div>
          )}
        </div>
        <div className="flex min-h-0 flex-1">
          <div
            ref={scroller}
            className={cn(
              "scrollbar-gutter-both min-h-0 min-w-0 flex-1 overflow-y-auto",
              chatOpen && "@max-4xl:hidden",
            )}
          >
            <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-6 pt-8 pb-16">
              {view === "sources" && board !== null ? (
                <SourcesView
                  environmentId={environmentId}
                  threadId={threadId}
                  reading={board.reading}
                  ideas={subject?.ideas ?? []}
                />
              ) : null}
              {view === "lesson" && steps.length > 1 ? (
                <Steps steps={steps} shown={step?.id} onPick={turnTo} />
              ) : null}
              {view !== "lesson" || step === undefined ? null : (
                <StepView
                  key={step.id}
                  threadRef={threadRef}
                  step={step}
                  idea={ideaOf(step.ideaId)?.title ?? null}
                  code={codeOf(step) ?? ""}
                  onCode={(code) => setDrafts((all) => ({ ...all, [step.id]: code }))}
                  teacherWorks={teacher === "working"}
                  // After theory there is no verdict to stay for.
                  onAnswer={() => (step.ask.kind === "read" ? turnTo(null) : setHeld(step.id))}
                />
              )}
              {view !== "lesson" ||
              board === null ||
              thread === null ||
              (step !== undefined && step.result === null) ? null : (
                <After
                  threadRef={threadRef}
                  teacher={teacher}
                  steps={steps}
                  first={steps.length === 0}
                  more={newest !== undefined && newest.id !== step?.id}
                  onMore={() => turnTo(null)}
                />
              )}
            </div>
          </div>
          <aside
            className={cn(
              "min-h-0 flex-col border-s border-border @4xl:flex @4xl:w-88 @4xl:shrink-0",
              chatOpen ? "flex @max-4xl:w-full @max-4xl:border-s-0" : "hidden",
            )}
          >
            <TeacherChat
              threadRef={threadRef}
              working={teacher === "working"}
              at={
                step === undefined || step.result !== null
                  ? undefined
                  : { title: step.title, code: codeOf(step) }
              }
            />
          </aside>
        </div>
      </div>
    </SidebarInset>
  );
}

/** Everything done so far, to look back at. */
function Steps(props: {
  readonly steps: LearnBoard["steps"];
  readonly shown: string | undefined;
  readonly onPick: (id: string | null) => void;
}) {
  const gt = useGT();
  return (
    <nav aria-label={gt`Steps so far`} className="mb-8">
      <ol className="flex flex-wrap items-center gap-x-0.5">
        {props.steps.map((step, index) => (
          <li key={step.id}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={step.title}
                    aria-current={step.id === props.shown ? "step" : undefined}
                    className="group/step grid h-6 w-4.5 cursor-pointer place-items-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => props.onPick(index === props.steps.length - 1 ? null : step.id)}
                  />
                }
              >
                <span
                  className={cn(
                    "h-1 w-3.5 rounded-full transition-[height] duration-150 group-hover/step:h-2 group-aria-[current=step]/step:h-2",
                    step.result === null
                      ? "bg-foreground"
                      : step.ask.kind === "read"
                        ? "bg-muted-foreground/60"
                        : step.result.verdict === "right"
                          ? "bg-success/70"
                          : step.result.verdict === "waiting"
                            ? "bg-muted-foreground/60"
                            : "bg-warning/80",
                  )}
                />
              </TooltipTrigger>
              <TooltipPopup>{step.title}</TooltipPopup>
            </Tooltip>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** What comes after a step: the next one, or a teacher at work on it. */
function After(props: {
  readonly threadRef: ReturnType<typeof scopeThreadRef>;
  readonly teacher: TeacherState;
  readonly steps: LearnBoard["steps"];
  readonly first: boolean;
  readonly more: boolean;
  readonly onMore: () => void;
}) {
  const send = useSendThreadMessage();
  const [sent, setSent] = useState(false);
  if (props.more)
    return (
      <div className="mt-8 motion-safe:animate-step-in">
        <Button size="lg" autoFocus onClick={props.onMore}>
          <T>Continue</T>
        </Button>
      </div>
    );
  const figure = (
    <CrewSprite
      member={TEACHER}
      pose={props.teacher === "working" ? "working" : props.teacher === "stuck" ? "needs" : "idle"}
      className={props.first ? "size-28" : "size-14"}
    />
  );
  return (
    <div
      role="status"
      className={cn(
        "flex gap-4 motion-safe:animate-step-in",
        props.first ? "m-auto flex-col items-center text-center" : "mt-10 items-center",
      )}
    >
      {figure}
      {props.teacher === "working" ? (
        <div>
          <p
            className={cn(
              props.first ? "text-xl font-semibold tracking-tight" : "text-sm font-medium",
            )}
          >
            {props.first ? <T>Setting up your first step</T> : <T>Preparing your next step</T>}
          </p>
          <p className="mt-1 max-w-sm text-sm text-balance text-muted-foreground">
            {props.first ? (
              <T>It shows your teacher where you stand, so the lesson starts there.</T>
            ) : (
              <T>It depends on what you just did, so it is made now.</T>
            )}
          </p>
        </div>
      ) : (
        <div className={cn("flex flex-col gap-3", props.first ? "items-center" : "items-start")}>
          <p className="text-sm font-medium">
            {props.teacher === "stuck" ? (
              <T>Your teacher is stuck</T>
            ) : props.first ? (
              <T>Your teacher needs an answer from you first</T>
            ) : (
              <T>That was the last step for now</T>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={sent}
              onClick={async () => {
                setSent(true);
                await send(props.threadRef, "Go on with the next step.");
                setSent(false);
              }}
            >
              <T>Go on</T>
            </Button>
            <Button
              size="sm"
              variant="ghost-muted"
              render={
                <Link
                  to="/$environmentId/$threadId"
                  params={buildThreadRouteParams(props.threadRef)}
                />
              }
            >
              <T>See everything they did</T>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
