import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";

import {
  followHandOvers,
  type StaffLaunch,
  type StaffMessage,
  type StaffRun,
} from "./followHandOvers.ts";

/** Further back, a reply shows without what became of it. */
const DAYS_BACK = 3;

/** What the chiefs passed on lately and who took it up, read from who wrote to whom. */
export const readHandOvers = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const since = DateTime.formatIso(DateTime.subtract(yield* DateTime.now, { days: DAYS_BACK }));
  const staff = yield* sql<{ readonly id: ThreadId; readonly role: string }>`
    SELECT thread_id AS "id", json_extract(payload_json, '$.staffRole') AS "role"
    FROM orchestration_v2_projection_threads
    WHERE json_extract(payload_json, '$.staffRole') IS NOT NULL AND deleted_at IS NULL
  `;
  const chiefIds = new Set(staff.flatMap(({ id, role }) => (role === "chief" ? [id] : [])));
  if (chiefIds.size === 0) return [];
  const staffIds = new Set(staff.map(({ id }) => id));
  const ids = [...staffIds];
  const messages = yield* sql<StaffMessage>`
    SELECT "threadId", "runId", "fromId", "at" FROM (
      SELECT messages.thread_id AS "threadId", messages.run_id AS "runId",
        messages.created_at AS "at",
        COALESCE(
          json_extract(messages.payload_json, '$.senderThreadId'),
          json_extract(messages.payload_json, '$.notification.source.launchedThreadId')
        ) AS "fromId"
      FROM orchestration_v2_projection_threads AS threads
      CROSS JOIN orchestration_v2_projection_messages AS messages
        ON messages.thread_id = threads.thread_id
      WHERE threads.updated_at >= ${since} AND messages.created_at >= ${since}
        AND messages.role = 'user'
        -- Reads as text first: parsing every message of these days takes many times longer.
        AND (instr(messages.payload_json, '"senderThreadId"') > 0
          OR instr(messages.payload_json, '"launchedThreadId"') > 0)
    )
    WHERE "fromId" IS NOT NULL AND (${sql.in("threadId", ids)} OR ${sql.in("fromId", ids)})
    ORDER BY "at"
  `;
  const runs = yield* sql<StaffRun>`
    SELECT run_id AS "id", thread_id AS "threadId", completed_at AS "completedAt",
      json_extract(payload_json, '$.startedAt') AS "startedAt"
    FROM orchestration_v2_projection_runs
    WHERE ${sql.in("thread_id", ids)} AND requested_at >= ${since}
      AND json_extract(payload_json, '$.startedAt') IS NOT NULL
    ORDER BY ordinal
  `;
  const launches = yield* sql<StaffLaunch>`
    SELECT "threadId", "at", "byId" FROM (
      SELECT thread_id AS "threadId", created_at AS "at",
        json_extract(payload_json, '$.launchedFrom.threadId') AS "byId"
      FROM orchestration_v2_projection_threads
      WHERE created_at >= ${since} AND deleted_at IS NULL
    )
    WHERE ${sql.in("byId", ids)}
    ORDER BY "at"
  `;
  return followHandOvers({ chiefIds, staffIds, messages, runs, launches });
}).pipe(Effect.withSpan("HandOvers.read"));
