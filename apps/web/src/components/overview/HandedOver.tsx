import { formatCompactRelativeElapsed } from "@t3tools/client-runtime/relative-time";
import { type HandOverState, resolveHandOver } from "@t3tools/client-runtime/state/hand-over";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isStaffThread } from "@t3tools/client-runtime/state/staff-inbox";
import type { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { HandOver } from "@t3tools/contracts/handOver";
import { REQUEST_STOPPED_BY_USER_REASON } from "@t3tools/contracts/orchestrationV2";
import { formatUsd } from "@t3tools/shared/usageFormat";
import { T, useGT, useMessages, Var } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useCrew } from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { cn } from "~/lib/utils";
import { useProject, useQuietThreadShells } from "~/state/entities";
import { useEnvironmentQueryData } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { textDirection } from "~/textDirection";

import { CrewFace } from "./CrewSprite";
import { useHandOvers } from "./useChiefCards";
import { useWorkingWords } from "./useWorkingWords";

type OpenThread = (threadId: ThreadId, environmentId?: EnvironmentId) => void;

/** How the requests stand that a chief passed on in this run, right under its words. */
export function HandedOver(props: {
  readonly threadRef: ScopedThreadRef;
  readonly runId: RunId;
  readonly onOpenThread: OpenThread;
}) {
  const { threadRef, runId } = props;
  const handOvers = useHandOvers();
  const threads = useQuietThreadShells();
  const own = handOvers.filter(
    ({ chiefId, chiefRunId }) => chiefId === threadRef.threadId && chiefRunId === runId,
  );
  if (own.length === 0) return null;
  const byId = new Map(
    threads.flatMap((thread) =>
      thread.environmentId === threadRef.environmentId ? [[thread.id, thread] as const] : [],
    ),
  );
  return (
    <ul className="mt-1 -ms-1.5 flex flex-col items-start">
      {own.map((handOver) => {
        const state = resolveHandOver(handOver, handOvers, byId);
        return state === null ? null : (
          <Line
            key={`${handOver.staffId}:${handOver.askedAt}`}
            handOver={handOver}
            state={state}
            onOpenThread={props.onOpenThread}
          />
        );
      })}
    </ul>
  );
}

function Line(props: {
  readonly handOver: HandOver;
  readonly state: HandOverState;
  readonly onOpenThread: OpenThread;
}) {
  const gt = useGT();
  const { kind, thread, at, moving } = props.state;
  const project = useProject({
    environmentId: thread.environmentId,
    projectId: thread.projectId,
  });
  const member = useCrew().get(thread.projectId);
  const name = project?.isScratch === true ? thread.title : (project?.title ?? thread.title);
  return (
    <li className="flex max-w-full min-w-0 items-center gap-1 motion-safe:animate-step-in">
      <button
        type="button"
        aria-label={gt`Open ${{ thread: thread.title }}`}
        onClick={() => props.onOpenThread(thread.id, thread.environmentId)}
        className="group/crew flex h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-start text-xs text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {member ? <CrewFace member={member} lit={kind !== "done"} className="m-0 size-5" /> : null}
        <span
          className={cn(
            "max-w-48 shrink-0 truncate font-medium",
            kind !== "done" && "text-foreground",
          )}
          dir={textDirection(name)}
        >
          {name}
        </span>
        {kind === "working" ? (
          <Words thread={thread} />
        ) : kind === "needs" ? (
          <span className="truncate font-medium text-warning-foreground">
            <T>Needs you</T>
          </span>
        ) : kind === "queued" ? (
          <span className="truncate">
            <T>Next, after what it is on now</T>
          </span>
        ) : kind === "stopped" ? (
          <span className="truncate">
            <T>Stopped</T>
          </span>
        ) : (
          <>
            <CheckIcon aria-hidden className="size-3.5 shrink-0 text-success-foreground" />
            <span className="truncate">
              <T>Done</T>
            </span>
          </>
        )}
        {kind === "queued" || kind === "stopped" ? null : (
          <Took from={props.handOver.askedAt} to={kind === "done" ? at : null} />
        )}
        {kind !== "done" || props.handOver.workerIds.length === 0 ? null : (
          <Cost environmentId={thread.environmentId} threadIds={props.handOver.workerIds} />
        )}
      </button>
      {moving.length === 0 ? null : <Stop name={name} threads={moving} />}
    </li>
  );
}

/** Its own component, as it reads the whole thread and only running ones are worth that. */
function Words(props: { readonly thread: EnvironmentThreadShell }) {
  const { text } = useWorkingWords(props.thread);
  return (
    <span
      key={text}
      className="min-w-0 truncate motion-safe:animate-step-in"
      dir={textDirection(text)}
    >
      {text === "" ? <T>Working on it</T> : text}
    </span>
  );
}

function Took(props: { readonly from: string; readonly to: string | null }) {
  const m = useMessages();
  const now = Date.parse(useNowMinute());
  const took = (props.to === null ? now : Date.parse(props.to)) - Date.parse(props.from);
  if (took < 60_000) return null;
  const time = formatCompactRelativeElapsed(took, m);
  return (
    <span className="shrink-0 tabular-nums">
      {props.to === null ? (
        time
      ) : (
        <T>
          in <Var>{time}</Var>
        </T>
      )}
    </span>
  );
}

function Cost(props: {
  readonly environmentId: EnvironmentId;
  readonly threadIds: ReadonlyArray<ThreadId>;
}) {
  const locale = useFormattingLocale();
  const costs = useEnvironmentQueryData(
    serverEnvironment.threadCosts({
      environmentId: props.environmentId,
      input: { threadIds: props.threadIds },
    }),
  );
  if (costs === null || costs.costUsd === null || costs.costUsd < 0.01) return null;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="shrink-0 tabular-nums" />}>
        {formatUsd(costs.costUsd, locale)}
      </TooltipTrigger>
      <TooltipPopup>
        <T>What the work cost at API prices. A subscription may already cover it.</T>
      </TooltipPopup>
    </Tooltip>
  );
}

export function Stop(props: {
  readonly name: string;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const gt = useGT();
  const interrupt = useAtomCommand(threadEnvironment.interruptTurn, { label: "stop a request" });
  const [stopping, setStopping] = useState(false);
  const stop = async () => {
    if (stopping) return;
    setStopping(true);
    await Promise.all(
      props.threads.map((thread) =>
        interrupt({
          environmentId: thread.environmentId,
          input: {
            threadId: thread.id,
            ...(thread.latestRun === null ? {} : { runId: thread.latestRun.runId }),
            reason: REQUEST_STOPPED_BY_USER_REASON,
            // Other requests wait behind this one with a lead or a chief.
            holdQueue: !isStaffThread(thread),
          },
        }),
      ),
    );
    setStopping(false);
  };
  return (
    <Button
      size="xs"
      variant="ghost-muted"
      aria-label={gt`Stop the work in ${{ name: props.name }}`}
      // Not `disabled`, which would drop the keyboard's place.
      aria-disabled={stopping}
      onClick={() => void stop()}
    >
      {stopping ? <T>Stopping</T> : <T context="verb, end running work">Stop</T>}
    </Button>
  );
}
