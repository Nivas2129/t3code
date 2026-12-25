import { RUN_LOG_LIMIT, RunLogEntry, type RunLogInput } from "@t3tools/contracts/project";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

const Row = Schema.Struct({ ...RunLogEntry.fields, byUser: Schema.BooleanFromBit });

/**
 * ponytail: no index covers `requested_at`, so this reads every run. It is asked for once per
 * opened page; add the index when that takes noticeable time.
 */
export const readRunLog = Effect.fn("RunLog.read")(function* (
  sql: SqlClient.SqlClient,
  input: RunLogInput,
) {
  const runs = yield* SqlSchema.findAll({
    Request: Schema.Struct({ since: Schema.String, until: Schema.String }),
    Result: Row,
    execute: ({ since, until }) => sql`
      SELECT
        runs.run_id AS "runId",
        runs.thread_id AS "threadId",
        threads.project_id AS "projectId",
        threads.title AS title,
        json_extract(threads.payload_json, '$.staffRole') AS "staffRole",
        runs.status AS status,
        json_extract(runs.payload_json, '$.startedAt') AS "startedAt",
        runs.completed_at AS "completedAt",
        messages.message_id IS NOT NULL
          AND COALESCE(json_extract(messages.payload_json, '$.createdBy'), 'user') = 'user'
          AND json_extract(messages.payload_json, '$.scheduledTaskId') IS NULL AS "byUser"
      FROM orchestration_v2_projection_runs AS runs
      JOIN orchestration_v2_projection_threads AS threads ON threads.thread_id = runs.thread_id
      LEFT JOIN orchestration_v2_projection_messages AS messages
        ON messages.message_id = json_extract(runs.payload_json, '$.userMessageId')
      WHERE runs.requested_at >= ${since}
        AND runs.requested_at < ${until}
        AND json_extract(runs.payload_json, '$.startedAt') IS NOT NULL
        AND threads.deleted_at IS NULL
        AND COALESCE(json_extract(threads.payload_json, '$.staffRole'), '') NOT IN ('teacher', 'reader')
      ORDER BY runs.requested_at DESC
      LIMIT ${RUN_LOG_LIMIT}
    `,
  })(input);
  return { runs: runs.toReversed() };
});
