import { assert, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { readHandOvers } from "./HandOvers.ts";

it.effect("reads from the messages between threads who took a request up", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const now = yield* DateTime.now;
    const at = (minutes: number) => DateTime.formatIso(DateTime.add(now, { minutes }));
    const thread = (id: string, minute: number, payload: Record<string, unknown>) => sql`
      INSERT INTO orchestration_v2_projection_threads (thread_id, project_id, title,
        default_provider, runtime_mode, interaction_mode, created_at, updated_at, payload_json)
      VALUES (${id}, 'p', ${id}, 'x', 'x', 'x', ${at(minute)}, ${at(minute)},
        ${JSON.stringify(payload)})
    `;
    const run = (id: string, threadId: string, from: number, to: number) => sql`
      INSERT INTO orchestration_v2_projection_runs
        (run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json)
      VALUES (${id}, ${threadId}, ${from}, 'x', 'completed', ${at(from)}, ${at(to)},
        ${JSON.stringify({ startedAt: at(from) })})
    `;
    const message = (threadId: string, runId: string, minute: number, payload: object) => sql`
      INSERT INTO orchestration_v2_projection_messages
        (message_id, thread_id, run_id, role, streaming, created_at, updated_at, payload_json)
      VALUES (${`${threadId}-${minute}`}, ${threadId}, ${runId}, 'user', 0, ${at(minute)},
        ${at(minute)}, ${JSON.stringify(payload)})
    `;
    assert.deepEqual(yield* readHandOvers, []);
    yield* thread("chief", 0, { staffRole: "chief" });
    yield* thread("lead", 0, { staffRole: "lead" });
    yield* thread("worker", 4, { launchedFrom: { threadId: "lead" } });
    yield* run("chief-1", "chief", 1, 3);
    yield* run("lead-1", "lead", 2, 5);
    yield* run("lead-2", "lead", 8, 10);
    yield* message("chief", "chief-1", 1, { text: "Fix it", createdBy: "user" });
    yield* message("lead", "lead-1", 2, {
      senderThreadId: "chief",
      text: "Fix the cart total. It is wrong with two coupons.",
    });
    yield* message("lead", "lead-2", 8, {
      notification: { source: { kind: "system", launchedThreadId: "worker" } },
    });
    yield* message("chief", "chief-2", 9, { senderThreadId: "lead", text: "Fixed in 12 places." });
    yield* sql`
      INSERT INTO orchestration_v2_projection_messages
        (message_id, thread_id, run_id, role, streaming, created_at, updated_at, payload_json)
      VALUES ('reply', 'chief', 'chief-2', 'assistant', 0, ${at(10)}, ${at(10)},
        ${JSON.stringify({ text: "**The cart total is right again.** Two coupons now count once each, and a test keeps it so." })})
    `;
    assert.deepEqual(
      (yield* readHandOvers).map((each) => ({ ...each })) as unknown,
      [
        {
          chiefId: "chief",
          chiefRunId: "chief-1",
          staffId: "lead",
          runIds: ["lead-1", "lead-2"],
          workerIds: ["worker"],
          askedAt: at(2),
          reportedAt: at(9),
          asked: "Fix the cart total",
          result: {
            title: "The cart total is right again",
            line: "Two coupons now count once each, and a test keeps it so.",
            runId: "chief-2",
          },
        },
      ] as unknown,
    );
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
