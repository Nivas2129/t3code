import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";

const LONGEST = 240;

const toolsOf = (
  items: ReadonlyArray<ThreadStructureVisibleTurnItem>,
  runId: RunId | null | undefined,
) =>
  new Set(
    items.flatMap(({ item }) =>
      item.runId === runId && item.type === "dynamic_tool"
        ? [resolveT3McpToolId(item.toolName)]
        : [],
    ),
  );

/** Whether a run gave work to another thread, as a chief does. */
export function passedWorkOn(
  items: ReadonlyArray<ThreadStructureVisibleTurnItem>,
  runId: RunId,
): boolean {
  const tools = toolsOf(items, runId);
  return tools.has("t3_lead_assign") || tools.has("t3_thread_launch");
}

/** Whether a run answers other threads only, so the user did not wait for what it says. */
export function answersThreadsOnly(
  items: ReadonlyArray<ThreadStructureVisibleTurnItem>,
  runId: RunId | null | undefined,
): boolean {
  const heard = items.flatMap(({ item }) =>
    item.runId !== runId
      ? []
      : item.type === "user_message"
        ? [item.createdBy]
        : item.type === "notification"
          ? ["agent"]
          : [],
  );
  return heard.length > 0 && heard.every((by) => by === "agent");
}

/**
 * Whether a chief's reply only says that it passed work on: the user asked for that a moment ago, so
 * it can stand back behind the replies that tell them something new.
 */
export function isHandOverNote(
  items: ReadonlyArray<ThreadStructureVisibleTurnItem>,
  runId: RunId | null | undefined,
  text: string,
): boolean {
  if (runId == null || text.length > LONGEST || /\n\s*\n|\?/.test(text.trim())) return false;
  const tools = toolsOf(items, runId);
  return tools.has("t3_lead_assign") && !tools.has("t3_card");
}
