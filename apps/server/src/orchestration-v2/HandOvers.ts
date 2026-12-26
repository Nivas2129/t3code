import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { HandOver } from "@t3tools/contracts/handOver";

import {
  followHandOvers,
  type StaffLaunch,
  type StaffMessage,
  type StaffRun,
} from "./followHandOvers.ts";
import { cardFromReply, titleFromRequest } from "./cardFromReply.ts";

/** Further back, a reply shows without what became of it. */
const DAYS_BACK = 3;

/** As much of a message as its first lines need. */
const OPENING_LENGTH = 1_200;
/** Shorter, a chief only says that it has heard. */
const TELLS_SOMETHING = 60;

/** Reads as text: parsing every message of these days takes many times longer. */
const FROM_A_THREAD = `role = 'user' AND (instr(payload_json, '"senderThreadId"') > 0
  OR instr(payload_json, '"launchedThreadId"') > 0)`;

/** Without it, each look reads every message of these days from the disk, and all else waits. */
export const indexHandOvers = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE INDEX IF NOT EXISTS chief_hand_over_messages
    ON orchestration_v2_projection_messages (created_at) WHERE ${sql.literal(FROM_A_THREAD)}
  `;
});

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
  const messages = yield* sql<StaffMessage & { readonly text: string | null }>`
    SELECT "threadId", "runId", "fromId", "at", "text" FROM (
      SELECT thread_id AS "threadId", run_id AS "runId", created_at AS "at",
        substr(json_extract(payload_json, '$.text'), 1, ${OPENING_LENGTH}) AS "text",
        COALESCE(
          json_extract(payload_json, '$.senderThreadId'),
          json_extract(payload_json, '$.notification.source.launchedThreadId')
        ) AS "fromId"
      FROM orchestration_v2_projection_messages
      WHERE created_at >= ${since} AND ${sql.literal(FROM_A_THREAD)}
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
  const requests = followHandOvers({ chiefIds, staffIds, messages, runs, launches });

  const wordsOf = new Map(
    messages.map((each) => [`${each.threadId}:${each.fromId}:${each.at}`, each]),
  );
  const heardOf = requests.map(({ chiefId, staffId, reportedAt }) =>
    wordsOf.get(`${chiefId}:${staffId}:${reportedAt}`),
  );
  const heardIn = [...new Set(heardOf.flatMap((heard) => heard?.runId ?? []))];
  const replies =
    heardIn.length === 0
      ? []
      : yield* sql<{ readonly runId: RunId; readonly text: string }>`
          SELECT run_id AS "runId",
            substr(json_extract(payload_json, '$.text'), 1, ${OPENING_LENGTH}) AS "text"
          FROM orchestration_v2_projection_messages
          WHERE ${sql.in("run_id", heardIn)} AND role = 'assistant'
            AND trim(json_extract(payload_json, '$.text')) <> ''
          ORDER BY created_at
        `;
  // The last words of a run are its answer.
  const replyOf = new Map(replies.map(({ runId, text }) => [runId, text]));
  return requests.map((request, index): HandOver => {
    const asked = wordsOf.get(`${request.staffId}:${request.chiefId}:${request.askedAt}`)?.text;
    const heard = heardOf[index];
    const reply = heard?.runId == null ? undefined : replyOf.get(heard.runId);
    const result =
      (reply !== undefined && reply.length > TELLS_SOMETHING ? cardFromReply(reply) : null) ??
      cardFromReply(heard?.text ?? "");
    return {
      ...request,
      asked: titleFromRequest(asked ?? ""),
      result:
        result === null
          ? null
          : { ...result, runId: reply === undefined ? null : (heard?.runId ?? null) },
    };
  });
}).pipe(Effect.withSpan("HandOvers.read"));
