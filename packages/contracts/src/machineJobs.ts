import * as Schema from "effect/Schema";

import { ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

/** How many builds and tests may run at once, when the user picks a number. */
export const MACHINE_JOB_SLOTS_MAX = 8;
export const MachineJobSlots = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(MACHINE_JOB_SLOTS_MAX),
);

/** What keeps the next job from starting: the user, earlier jobs, or the state of the computer. */
export const MachineJobWait = Schema.Literals(["held", "turn", "disk", "memory", "busy"]);
export type MachineJobWait = typeof MachineJobWait.Type;

/** A build, test run or other heavy command that takes its turn on this computer. */
export const MachineJob = Schema.Struct({
  id: Schema.String,
  /** The thread whose agent asked for it; null for one started elsewhere. */
  threadId: Schema.NullOr(ThreadId),
  title: Schema.String,
  command: Schema.String,
  cwd: Schema.String,
  askedAt: Schema.String,
  /** Null while it waits. */
  startedAt: Schema.NullOr(Schema.String),
});
export type MachineJob = typeof MachineJob.Type;

export const MachineJobs = Schema.Struct({
  /** The user keeps new jobs from starting. */
  held: Schema.Boolean,
  /** Why the first in line waits; null when nobody waits. */
  waitsFor: Schema.NullOr(MachineJobWait),
  /** Running ones first, then those in line, in their order. */
  jobs: Schema.Array(MachineJob),
});
export type MachineJobs = typeof MachineJobs.Type;

/** `first`: goes next. `start`: starts now, whatever the computer does. `stop`: ends it, or leaves the line. */
export const MachineJobAction = Schema.Literals(["first", "start", "stop"]);
export type MachineJobAction = typeof MachineJobAction.Type;

export const MachineJobActInput = Schema.Struct({
  id: TrimmedNonEmptyString,
  action: MachineJobAction,
});
export type MachineJobActInput = typeof MachineJobActInput.Type;

export class MachineJobError extends Schema.TaggedError<MachineJobError>()("MachineJobError", {
  detail: Schema.String,
}) {
  override get message(): string {
    return this.detail;
  }
}
