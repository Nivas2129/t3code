import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQueryData } from "~/state/query";

/** Text agents write in Markdown, as one plain run of sentences. */
export const plainReply = (text: string) =>
  text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!?\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:[#>]+|[-*]|\d+\.)\s+|\*{1,3}|`/gm, "")
    .replace(/\s+/g, " ")
    .trim();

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
  return reply?.text == null ? null : plainReply(reply.text);
}
