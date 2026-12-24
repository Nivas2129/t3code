import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import { RunId } from "@t3tools/contracts/baseSchemas";
import { expect, test } from "vite-plus/test";

import { answersThreadsOnly, isHandOverNote, passedWorkOn } from "./handOverNote";

const runId = RunId.make("run");
const called = (...tools: ReadonlyArray<string>) =>
  tools.map(
    (tool) =>
      ({
        item: { runId, type: "dynamic_tool", toolName: `mcp__t3-code__${tool}` },
      }) as unknown as ThreadStructureVisibleTurnItem,
  );

test("tells a run that heard only from threads from one the user wrote to", () => {
  const heard = (...by: ReadonlyArray<string>) =>
    by.map(
      (createdBy) =>
        ({
          item: { runId, type: "user_message", createdBy },
        }) as unknown as ThreadStructureVisibleTurnItem,
    );
  expect(answersThreadsOnly(heard("agent", "agent"), runId)).toBe(true);
  expect(answersThreadsOnly(heard("agent", "user"), runId)).toBe(false);
  expect(answersThreadsOnly([], runId)).toBe(false);
  expect(passedWorkOn(called("t3_lead_assign"), runId)).toBe(true);
  expect(passedWorkOn(called("t3_overview"), runId)).toBe(false);
});

test("tells a note that work was passed on from one with news", () => {
  const note = "The storefront lead has it.";
  expect(isHandOverNote(called("t3_overview", "t3_lead_assign"), runId, note)).toBe(true);
  expect(isHandOverNote(called("t3_lead_assign", "t3_card"), runId, note)).toBe(false);
  expect(isHandOverNote(called("t3_overview"), runId, note)).toBe(false);
  expect(isHandOverNote(called("t3_lead_assign"), RunId.make("other"), note)).toBe(false);
  expect(isHandOverNote(called("t3_lead_assign"), runId, "Passed on. Which branch?")).toBe(false);
  expect(isHandOverNote(called("t3_lead_assign"), runId, `${note}\n\nAnd one more.`)).toBe(false);
});
