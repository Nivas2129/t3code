import { workEntryIconName } from "@t3tools/client-runtime/work-log/entry-icon";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import { useMessages } from "gt-react";

import {
  liveWorkEntryLabel,
  workEntryIsVisibleInGroup,
} from "~/components/chat/MessagesTimeline.logic";
import { WorkEntryIcon } from "~/components/chat/TimelineToolActivityIcon";
import { PersonWords } from "~/components/people/PersonWords";
import { plainReply } from "~/hooks/useRunReply";
import type { MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import {
  deriveTimelineEntriesFromVisibleTurnItems,
  type WorkLogEntry,
  workEntryDisplayIndicatesToolFailure,
} from "~/session-logic";
import { textDirection } from "~/textDirection";

const ITEM_LIMIT = 40;
const LINE_LIMIT = 16;

type TailLine =
  | { readonly kind: "said" | "told"; readonly id: string; readonly text: string }
  | {
      readonly kind: "did";
      readonly id: string;
      readonly entry: WorkLogEntry;
      readonly text: string;
      readonly times: number;
    };

/** The newest things a thread said and did, oldest first. The same step over and over is one line. */
function tailOf(detail: OrchestrationV2ThreadProjection, runId: RunId | null, m: MessageResolver) {
  const lines: Array<TailLine> = [];
  for (const entry of deriveTimelineEntriesFromVisibleTurnItems({
    visibleTurnItems: detail.visibleTurnItems
      .slice(-ITEM_LIMIT)
      // What earlier jobs left behind is not what it does now.
      .filter(({ item }) => item.runId === runId),
    optimisticMessages: [],
    resolve: m,
  })) {
    if (entry.kind === "message") {
      const text = entry.message.text.trim();
      if (text !== "")
        lines.push({ kind: entry.message.role === "user" ? "told" : "said", id: entry.id, text });
    } else if (entry.kind === "work" && workEntryIsVisibleInGroup(entry.entry, true)) {
      const active = entry.entry.toolLifecycleStatus === "inProgress";
      const text = liveWorkEntryLabel(entry.entry, undefined, active, m);
      const last = lines.at(-1);
      if (last?.kind === "did" && last.text === text)
        lines[lines.length - 1] = { ...last, entry: entry.entry, times: last.times + 1 };
      else lines.push({ kind: "did", id: entry.id, entry: entry.entry, text, times: 1 });
    }
  }
  return lines.slice(-LINE_LIMIT);
}

/** A thread's last moves, newest at the bottom, running off the top. */
export function LiveTail(props: {
  readonly detail: OrchestrationV2ThreadProjection;
  readonly runId: RunId | null;
  readonly done: boolean;
}) {
  const m = useMessages();
  const lines = tailOf(props.detail, props.runId, m);
  const result = props.done ? lines.findLast(({ kind }) => kind === "said") : undefined;
  // A result is read from its start, not from where the work ended.
  if (result !== undefined)
    return (
      // The wheel moves the page past every tile; one the user clicks into scrolls by itself.
      <div
        tabIndex={0}
        className="-me-2 min-h-0 flex-1 overflow-hidden rounded-sm mask-b-from-85% pe-2 outline-none focus-within:overflow-y-auto focus-within:mask-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-safe:animate-step-in"
      >
        <PersonWords text={result.text} />
      </div>
    );
  return (
    <ol className="flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-hidden mask-t-from-75%">
      {lines.map((line, index) => {
        const newest = index === lines.length - 1;
        return (
          <li
            key={line.id}
            className={cn(
              "min-w-0 shrink-0 motion-safe:animate-step-in",
              line.kind === "told" && "max-w-[85%] self-end",
            )}
          >
            {line.kind === "did" ? (
              <span
                className={cn(
                  "flex min-w-0 items-center gap-2 text-xs leading-5 transition-colors duration-300",
                  workEntryDisplayIndicatesToolFailure(line.entry)
                    ? "text-destructive-foreground"
                    : newest
                      ? "text-foreground"
                      : "text-muted-foreground",
                )}
              >
                <WorkEntryIcon
                  name={workEntryIconName(line.entry)}
                  className="size-3.5 shrink-0 opacity-80"
                />
                <span className="min-w-0 truncate" dir={textDirection(line.text)}>
                  {line.text}
                </span>
                {line.times > 1 ? (
                  <span className="shrink-0 tabular-nums text-muted-foreground">×{line.times}</span>
                ) : null}
              </span>
            ) : line.kind === "told" ? (
              <p
                className="line-clamp-2 rounded-xl rounded-tr-sm bg-accent px-2.5 py-1 text-xs leading-5 text-accent-foreground wrap-anywhere"
                dir={textDirection(line.text)}
              >
                {plainReply(line.text)}
              </p>
            ) : newest ? (
              <PersonWords text={line.text} />
            ) : (
              <p
                className="line-clamp-3 text-sm text-muted-foreground wrap-anywhere"
                dir={textDirection(line.text)}
              >
                {plainReply(line.text)}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
