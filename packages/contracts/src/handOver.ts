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
});
export type HandOver = typeof HandOver.Type;
