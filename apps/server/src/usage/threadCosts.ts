import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadCosts } from "@t3tools/contracts/threadCosts";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

import type { SessionUse, UsageService } from "./UsageService.ts";

/** The threads and, for each, the ones its agent delegated to, with the sessions they ran in. */
const readSessions = Effect.fn("ThreadCosts.readSessions")(function* (
  sql: SqlClient.SqlClient,
  threadIds: ReadonlyArray<ThreadId>,
) {
  const rows = yield* sql<{
    readonly sessionId: string;
    readonly helper: number;
    readonly forkedAt: string | null;
  }>`
    WITH RECURSIVE family(thread_id, helper) AS (
      SELECT thread_id, 0 FROM orchestration_v2_projection_threads
      WHERE ${sql.in("thread_id", threadIds)}
      UNION
      SELECT child.thread_id, 1
      FROM family
      JOIN orchestration_v2_projection_threads parent ON parent.thread_id = family.thread_id
      JOIN orchestration_v2_projection_threads child
        ON CASE WHEN json_valid(child.payload_json)
          THEN json_extract(child.payload_json, '$.lineage.rootThreadId')
        END = json_extract(parent.payload_json, '$.lineage.rootThreadId')
      WHERE json_extract(child.payload_json, '$.lineage.relationshipToParent') = 'subagent'
        AND json_extract(child.payload_json, '$.lineage.parentThreadId') = family.thread_id
    )
    SELECT
      json_extract(session.payload_json, '$.nativeThreadRef.nativeId') AS sessionId,
      min(family.helper) AS helper,
      min(CASE WHEN json_extract(thread.payload_json, '$.lineage.relationshipToParent') = 'fork'
        THEN thread.created_at END) AS forkedAt
    FROM family
    JOIN orchestration_v2_projection_threads thread ON thread.thread_id = family.thread_id
    JOIN orchestration_v2_projection_provider_threads session
      ON session.thread_id = family.thread_id
    WHERE json_valid(session.payload_json)
      AND json_extract(session.payload_json, '$.nativeThreadRef.nativeId') IS NOT NULL
    GROUP BY sessionId
  `;
  return new Map<string, SessionUse>(
    rows.map(({ sessionId, helper, forkedAt }) => [
      sessionId,
      // A fork's transcript starts with a copy of what the original already paid for.
      { helper: helper === 1, sinceMs: forkedAt === null ? 0 : Date.parse(forkedAt) },
    ]),
  );
});

export const readThreadCosts = Effect.fn("ThreadCosts.read")(function* (
  sql: SqlClient.SqlClient,
  usage: UsageService["Service"],
  threadIds: ReadonlyArray<ThreadId>,
) {
  const sessions = threadIds.length === 0 ? new Map() : yield* readSessions(sql, threadIds);
  return sessions.size === 0
    ? ({ costUsd: null, helpersUsd: 0, helpers: 0, partial: false } satisfies ThreadCosts)
    : yield* usage.readSessionCosts(sessions);
});
