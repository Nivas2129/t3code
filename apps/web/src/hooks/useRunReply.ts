import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";

import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQueryData } from "~/state/query";

/** Text agents write in Markdown, as one plain run of sentences. */
export const plainReply = (text: string) =>
  text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!?\[([^\]]+)\]\([^)]*\)/g, "$1")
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
  const reply = useEnvironmentQueryData(
    thread === undefined || run?.completedAt == null
      ? null
      : projectEnvironment.runReply({
          environmentId: thread.environmentId,
          input: { runId: run.runId },
        }),
  );
  return reply?.text ?? null;
}
