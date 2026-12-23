import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as Option from "effect/Option";

import { plainReply, saidThisRun } from "~/hooks/useRunReply";
import { findLatestTaskList } from "~/session-logic";
import { useEnvironmentThread } from "~/state/threads";

/** What a thread at work is on right now, in its own words. Empty until it has said something. */
export function useWorkingWords(thread: EnvironmentThreadShell) {
  const detail = Option.getOrNull(useEnvironmentThread(thread.environmentId, thread.id).data);
  const steps = findLatestTaskList(detail)?.steps ?? [];
  const step = steps.find((candidate) => candidate.status === "running")?.text;
  // Agents say what they do next at the end of what they write.
  const said = saidThisRun(detail, thread)?.split(/\n+/) ?? [];
  // A row of a table says nothing on its own.
  const text = step ?? plainReply(said.findLast((line) => /^\s*[^|\s]/.test(line)) ?? "");
  return { text, steps, done: steps.filter((item) => item.status === "completed").length };
}
