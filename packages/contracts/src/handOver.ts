import * as Schema from "effect/Schema";

import { RunId, ThreadId } from "./baseSchemas.ts";

/** One request a Chief of Staff passed on, and who took it up. */
export const HandOver = Schema.Struct({
  /** The chief's thread and the run it passed the request on in. */
  chiefId: ThreadId,
  chiefRunId: RunId,
  /** Whom it went to: a project's lead, or another Chief of Staff. */
  staffId: ThreadId,
  /** That thread's runs that were about this request. */
  runIds: Schema.Array(RunId),
  /** The threads that do the work, in the order they joined. */
  workerIds: Schema.Array(ThreadId),
  askedAt: Schema.String,
  /** When the chief last heard back about it. */
  reportedAt: Schema.NullOr(Schema.String),
  /** How the request opens. Absent from an older server, like what follows. */
  asked: Schema.optional(Schema.String),
  /** What the chief last heard about it, in short. Null while it has heard nothing. */
  result: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        title: Schema.String,
        line: Schema.String,
        /** The chief's run that tells it in full. Null when the chief wrote nothing about it. */
        runId: Schema.NullOr(RunId),
      }),
    ),
  ),
});
export type HandOver = typeof HandOver.Type;
