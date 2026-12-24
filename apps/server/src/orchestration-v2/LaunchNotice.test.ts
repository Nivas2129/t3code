import { expect, it } from "@effect/vitest";
import {
  type OrchestrationV2TurnItem,
  REQUEST_STOPPED_BY_USER_REASON,
  RUN_STOPPED_BY_USER_REASON,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { readOwedNotices, stoppedWithItsRequest } from "./LaunchNotice.ts";

it.layer(SqlitePersistence.layerMemory)("LaunchNotice", (it) => {
  it.effect("finds after a restart what staff started and never heard back about", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      // The test clock starts in 1970.
      const now = DateTime.formatIso(yield* DateTime.now);
      const thread = (id: string, payload: object, project = "p") => sql`
        INSERT INTO orchestration_v2_projection_threads
          (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, payload_json)
        VALUES (${id}, ${project}, ${id}, 'claude', 'full-access', 'default', ${now}, ${now}, ${JSON.stringify(payload)})
      `;
      const run = (threadId: string, ordinal: number, at = now) => sql`
        INSERT INTO orchestration_v2_projection_runs
          (run_id, thread_id, ordinal, provider, status, requested_at, payload_json)
        VALUES (${`${threadId}-${ordinal}`}, ${threadId}, ${ordinal}, 'claude', 'interrupted', ${at}, '{}')
      `;
      const message = (id: string, threadId: string, runId: string, payload: object) => sql`
        INSERT INTO orchestration_v2_projection_messages
          (message_id, thread_id, run_id, role, streaming, created_at, updated_at, payload_json)
        VALUES (${id}, ${threadId}, ${runId}, 'user', 0, ${now}, ${now}, ${JSON.stringify(payload)})
      `;
      const from = (threadId: string) => ({ launchedFrom: { threadId } });
      yield* thread("lead", { staffRole: "lead", archivedAt: null });
      yield* thread("retired", { staffRole: "lead", archivedAt: now });
      yield* thread("plain", {});
      yield* thread("cut", from("lead"));
      yield* run("cut", 1);
      yield* thread("told", from("lead"));
      yield* run("told", 1);
      yield* message("message:launch-notice:here:told:told-1", "lead", "lead-1", {});
      yield* thread("for-retired", from("retired"));
      yield* run("for-retired", 1);
      yield* thread("for-plain", from("plain"));
      yield* run("for-plain", 1);
      yield* thread("old", from("lead"));
      yield* run("old", 1, "1969-01-01T00:00:00.000Z");
      // The user wrote the first message; the lead sent it back with the second.
      yield* thread("again", {});
      yield* run("again", 1);
      yield* run("again", 2);
      yield* message("m", "again", "again-2", { senderThreadId: "lead" });
      yield* thread("other-project", {}, "q");
      yield* run("other-project", 1);
      yield* message("n", "other-project", "other-project-1", { senderThreadId: "lead" });

      const owed = yield* readOwedNotices();
      expect(owed.map(({ callerId, runId }) => [callerId, runId]).sort()).toEqual([
        ["lead", "again-2"],
        ["lead", "cut-1"],
      ]);
    }),
  );
});

it("tells a dropped request from a run the user only stopped", () => {
  const stop = (message: string) =>
    stoppedWithItsRequest({ type: "run_interrupt_request", message } as OrchestrationV2TurnItem);
  expect(stop(REQUEST_STOPPED_BY_USER_REASON)).toBe(true);
  expect(stop(RUN_STOPPED_BY_USER_REASON)).toBe(false);
  expect(stoppedWithItsRequest(null)).toBe(false);
});
