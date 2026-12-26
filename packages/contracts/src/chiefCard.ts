import * as Schema from "effect/Schema";

import { HandOver } from "./handOver.ts";
import { MessageId, ProjectId, RunId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const CHIEF_CARD_REPLY_LIMIT = 3;

/** Names a task across its cards, so that a newer one takes the older one's place. */
export const ChiefCardTask = TrimmedNonEmptyString.check(Schema.isMaxLength(60));

/** What a Chief of Staff wants the user to see about one task, until they have dealt with it. */
export const ChiefCard = Schema.Struct({
  /** The chief's. */
  threadId: ThreadId,
  task: ChiefCardTask,
  title: Schema.String,
  line: Schema.String,
  /** What only the user can give to move it forward: their word, or something they do. Null: news. */
  needs: Schema.NullOr(Schema.Literals(["answer", "action"])),
  /** Whose lead brings it. */
  projectId: Schema.NullOr(ProjectId),
  /** What the user would likely say to it, sent as typed. */
  replies: Schema.Array(Schema.String),
  /** The pull request whose merge moves it on, until its change is live. */
  pullRequest: Schema.NullOr(Schema.String),
  runId: RunId,
  /** The chief's words that belong to it. Null while it still writes them. */
  messageId: Schema.NullOr(MessageId),
  /** Since when the task waits for the user. A newer card about it keeps this. */
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type ChiefCard = typeof ChiefCard.Type;

const PullRequestUrl = TrimmedNonEmptyString.check(
  Schema.isMaxLength(500),
  Schema.isPattern(/^https?:\/\//),
);

/** What the staff knows about an open pull request that its page does not say. */
export const MergeNote = Schema.Struct({
  url: PullRequestUrl,
  /** What the people who use the project get from it. */
  gain: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  /** What can go wrong once it is merged. */
  risk: Schema.Literals(["low", "medium", "high"]),
  /** Pull requests that have to be merged before it. */
  after: Schema.Array(PullRequestUrl).check(Schema.isMaxLength(10)),
  /** What is still missing, in words. Null when it can be merged. */
  waitsFor: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(120))),
  /** What the user has to do once it is merged, until they have. Absent from an older server. */
  afterMerge: Schema.optional(Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(160)))),
});
export type MergeNote = typeof MergeNote.Type;

export const ChiefCardListInput = Schema.Struct({});
export const ChiefCardList = Schema.Struct({
  cards: Schema.Array(ChiefCard),
  /** What the chiefs passed on lately, for the chat to show how it goes. */
  handOvers: Schema.Array(HandOver),
  /** For the list of what is left to merge. Absent from an older server. */
  mergeNotes: Schema.optional(Schema.Array(MergeNote)),
});
export type ChiefCardList = typeof ChiefCardList.Type;

export const ChiefCardClearInput = Schema.Struct({
  threadId: ThreadId,
  task: ChiefCardTask,
  /** Of the card the user saw; one that has changed since stays. */
  updatedAt: Schema.String,
  /** Its pull request was merged from the card, which now stays as news until the change is live. */
  merged: Schema.optional(Schema.Boolean),
});
export type ChiefCardClearInput = typeof ChiefCardClearInput.Type;

/** The user has done what a merged pull request still needed from them. */
export const MergeStepDoneInput = Schema.Struct({ url: PullRequestUrl });
export type MergeStepDoneInput = typeof MergeStepDoneInput.Type;

export class ChiefCardError extends Schema.TaggedError<ChiefCardError>()("ChiefCardError", {
  message: Schema.String,
}) {}
