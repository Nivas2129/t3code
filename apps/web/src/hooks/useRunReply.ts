import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as Option from "effect/Option";

import { useIsPlainServer } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQueryData } from "~/state/query";
import { useEnvironmentThread } from "~/state/threads";

/** Text agents write in Markdown, as one plain run of sentences. */
export const plainReply = (text: string) =>
  text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    // Cells mean nothing without their table.
    .replace(/^\s*\|.*$/gm, " ")
    // The end may be cut off in the middle of a link.
    .replace(/!?\[([^\]]+)\]\([^)]*(?:\)|$)/g, "$1")
    .replace(/^\s*(?:[#>]+|[-*]|\d+\.)\s+|\*{1,3}|`/gm, "")
    // A path that names every folder leaves no room for the sentence around it.
    .replace(/(?<![\w.:/~])~?(?:\/[\w.@+-]+){3,}/g, (path) => path.slice(path.lastIndexOf("/") + 1))
    .replace(/\s+/g, " ")
    .trim();

/** What the agent wrote last in the run under way; an earlier run's words would be old news. */
export const saidThisRun = (
  detail: OrchestrationV2ThreadProjection | null,
  thread: EnvironmentThreadShell,
) =>
  detail?.messages.findLast(
    (message) =>
      message.role === "assistant" &&
      message.runId === (thread.latestRun?.runId ?? null) &&
      message.text.trim() !== "",
  )?.text;

/** How the thread's last finished run ended, in the agent's words. Null while unknown. */
export function useRunReply(thread: EnvironmentThreadShell | undefined): string | null {
  const run = thread?.latestRun;
  const environmentId = thread?.environmentId ?? null;
  // A plain server cannot be asked for one reply, so the thread itself is read there.
  const plain = useIsPlainServer(environmentId) && run?.completedAt != null;
  const detail = Option.getOrNull(
    useEnvironmentThread(plain ? environmentId : null, plain ? (thread?.id ?? null) : null).data,
  );
  const reply = useEnvironmentQueryData(
    plain || thread === undefined || run?.completedAt == null
      ? null
      : projectEnvironment.runReply({
          environmentId: thread.environmentId,
          input: { runId: run.runId },
        }),
  );
  if (plain && thread !== undefined) return saidThisRun(detail, thread) ?? null;
  return reply?.text ?? null;
}
