import { RunId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

/** Enough for the two lines a list shows; the thread has the rest. */
const REPLY_LENGTH = 600;

export const readRunReply = Effect.fn("RunReply.read")(function* (
  sql: SqlClient.SqlClient,
  runId: RunId,
) {
  const row = yield* SqlSchema.findOneOption({
    Request: Schema.Struct({ runId: RunId, length: Schema.Number }),
    Result: Schema.Struct({ text: Schema.String }),
    execute: (request) => sql`
      SELECT substr(json_extract(payload_json, '$.text'), 1, ${request.length}) AS text
      FROM orchestration_v2_projection_messages
      WHERE run_id = ${request.runId}
        AND role = 'assistant'
        AND streaming = 0
        AND trim(COALESCE(json_extract(payload_json, '$.text'), '')) <> ''
      ORDER BY created_at DESC, message_id DESC
      LIMIT 1
    `,
  })({ runId, length: REPLY_LENGTH });
  return { text: Option.match(row, { onNone: () => null, onSome: ({ text }) => text }) };
});
