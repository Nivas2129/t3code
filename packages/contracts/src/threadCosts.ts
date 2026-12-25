import * as Schema from "effect/Schema";

import { NonNegativeInt, ThreadId } from "./baseSchemas.ts";

export const ThreadCostsInput = Schema.Struct({
  threadIds: Schema.Array(ThreadId).check(Schema.isMaxLength(100)),
});
export type ThreadCostsInput = typeof ThreadCostsInput.Type;

/** What threads cost together at the providers' API prices, whatever plan paid for it. */
export const ThreadCosts = Schema.Struct({
  /** Null when no usage of theirs was found, or none of it has a known price. */
  costUsd: Schema.NullOr(Schema.Number),
  /** The part of it their subagents and delegated tasks used. */
  helpersUsd: Schema.Number,
  helpers: NonNegativeInt,
  /** Some of the usage has no known price, so it really cost more. */
  partial: Schema.Boolean,
});
export type ThreadCosts = typeof ThreadCosts.Type;
