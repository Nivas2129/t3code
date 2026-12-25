import * as Schema from "effect/Schema";

import { ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";

/** How well a piece of recall went, in the learner's or the teacher's judgement. */
export const LearnGrade = Schema.Literals(["again", "hard", "good", "easy"]);
export type LearnGrade = typeof LearnGrade.Type;

/** How long an idea is likely to stay with the learner. */
export const LearnMemory = Schema.Struct({
  /** Days until about one time in ten it is gone. */
  days: Schema.Number,
  lastAt: Schema.String,
  dueAt: Schema.String,
  /** Times it slipped after it had been known. */
  lapses: Schema.Number,
});
export type LearnMemory = typeof LearnMemory.Type;

/** Names an idea within its subject, for its life. */
export const LearnIdeaId = Schema.String.check(Schema.isPattern(/^\S+$/), Schema.isMaxLength(60));

/** One thing to understand: a star on the learner's map. */
export const LearnIdea = Schema.Struct({
  id: LearnIdeaId,
  title: Schema.String,
  /** What it is good for, in a line. */
  why: Schema.String,
  /** Ideas it builds on. */
  after: Schema.Array(LearnIdeaId),
  /** Null until the learner first used it. */
  memory: Schema.NullOr(LearnMemory),
});
export type LearnIdea = typeof LearnIdea.Type;

export const LearnSubject = Schema.Struct({
  /** The teacher's thread, which is the subject's id. */
  threadId: ThreadId,
  title: Schema.String,
  /** What the learner wants to be able to do. */
  goal: Schema.String,
  ideas: Schema.Array(LearnIdea),
  /** Steps done, and whether one waits for the learner. */
  done: Schema.Number,
  waiting: Schema.Boolean,
  createdAt: Schema.String,
  /** When the learner last did something in it. */
  lastAt: Schema.String,
});
export type LearnSubject = typeof LearnSubject.Type;

/** A question to answer from memory, asked when its idea is about to fade. */
export const LearnRecall = Schema.Struct({
  id: Schema.String,
  threadId: ThreadId,
  ideaId: LearnIdeaId,
  question: Schema.String,
  answer: Schema.String,
});
export type LearnRecall = typeof LearnRecall.Type;

/** What the teachers know about the learner, over all subjects. */
export const LearnNote = Schema.Struct({ id: Schema.String, text: Schema.String });
export type LearnNote = typeof LearnNote.Type;
export const LEARN_NOTE_MAX_CHARS = 240;

export const LearnState = Schema.Struct({
  subjects: Schema.Array(LearnSubject),
  /** One per idea, for when it is due. */
  recalls: Schema.Array(LearnRecall),
  notes: Schema.Array(LearnNote),
});
export type LearnState = typeof LearnState.Type;

export const LearnLanguage = Schema.Literals([
  "python",
  "javascript",
  "typescript",
  "c",
  "cpp",
  "go",
  "rust",
]);
export type LearnLanguage = typeof LearnLanguage.Type;

/** What the learner does with a step. */
export const LearnAsk = Schema.Union([
  /** Theory: nothing to answer. */
  Schema.Struct({ kind: Schema.Literal("read") }),
  Schema.Struct({ kind: Schema.Literal("choose"), options: Schema.Array(Schema.String) }),
  Schema.Struct({ kind: Schema.Literal("explain") }),
  Schema.Struct({
    kind: Schema.Literal("code"),
    language: LearnLanguage,
    starter: Schema.String,
    /** The checks its code has to pass, for whoever wants to read them. */
    tests: Schema.String,
  }),
]);
export type LearnAsk = typeof LearnAsk.Type;

/** An interactive page, published like the ones in a chat. */
export const LearnPage = Schema.Struct({
  attachmentId: Schema.String,
  title: Schema.String,
  height: Schema.Number,
  heights: Schema.optionalKey(Schema.Array(Schema.Tuple([Schema.Int, Schema.Int]))),
});
export type LearnPage = typeof LearnPage.Type;

export const LearnResult = Schema.Struct({
  /** The chosen option, the learner's words or their code. */
  answer: Schema.String,
  /** `waiting`: the teacher still has to read it. */
  verdict: Schema.Literals(["right", "partly", "wrong", "shown", "waiting"]),
  /** Why, to read under the answer. */
  why: Schema.String,
  /** The right option or a solution, once it gives nothing away. */
  solution: Schema.NullOr(Schema.String),
  at: Schema.String,
});
export type LearnResult = typeof LearnResult.Type;

export const LearnStep = Schema.Struct({
  id: Schema.String,
  ideaId: Schema.NullOr(LearnIdeaId),
  title: Schema.String,
  /** Markdown. */
  body: Schema.String,
  page: Schema.NullOr(LearnPage),
  ask: LearnAsk,
  /** From a nudge to nearly the answer. */
  hints: Schema.Array(Schema.String),
  result: Schema.NullOr(LearnResult),
});
export type LearnStep = typeof LearnStep.Type;

/** A paper, post or page that was read for the learner. */
export const LearnSource = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** Who wrote it, and where. */
  by: Schema.String,
  year: Schema.NullOr(Schema.Int),
  kind: Schema.Literals(["paper", "blog", "docs", "talk", "code", "book"]),
  url: Schema.String.check(Schema.isPattern(/^https?:\/\/\S+$/), Schema.isMaxLength(600)),
  /** What it is and why it is worth the time. */
  gist: Schema.String,
  /** What to take from it. */
  points: Schema.Array(Schema.String),
  /** The part worth reading in the original. */
  part: Schema.String,
  ideaId: Schema.NullOr(LearnIdeaId),
});
export type LearnSource = typeof LearnSource.Type;

export const LearnReading = Schema.Struct({
  /** The thread that looks for sources, once there is one. */
  readerId: Schema.NullOr(ThreadId),
  /** What the sources say together, in Markdown. */
  digest: Schema.String,
  sources: Schema.Array(LearnSource),
});
export type LearnReading = typeof LearnReading.Type;

export const LearnBoard = Schema.Struct({
  threadId: ThreadId,
  reading: LearnReading,
  /** Every step up to the one the learner is at, oldest first. */
  steps: Schema.Array(LearnStep),
});
export type LearnBoard = typeof LearnBoard.Type;

export const LearnBoardInput = Schema.Struct({ threadId: ThreadId });
export type LearnBoardInput = typeof LearnBoardInput.Type;

const LEARN_ASK_MAX_CHARS = 4_000;

export const LearnStartInput = Schema.Struct({
  /** What to learn, in the learner's words. */
  ask: TrimmedNonEmptyString.check(Schema.isMaxLength(LEARN_ASK_MAX_CHARS)),
  /** Learn from the code of this project. */
  projectId: Schema.optional(ProjectId),
  /** Whose account and model the teacher uses. */
  chiefId: Schema.optional(TrimmedNonEmptyString),
  /** For when nothing else names a model. */
  modelSelection: Schema.optional(ModelSelection),
});
export type LearnStartInput = typeof LearnStartInput.Type;

export const LearnStartResult = Schema.Struct({ threadId: ThreadId });

export const LearnResearchInput = Schema.Struct({
  threadId: ThreadId,
  /** What to look for beyond the subject itself. */
  ask: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(LEARN_ASK_MAX_CHARS))),
});
export type LearnResearchInput = typeof LearnResearchInput.Type;

const LEARN_ANSWER_MAX_CHARS = 60_000;

export const LearnAnswerInput = Schema.Struct({
  threadId: ThreadId,
  stepId: Schema.String,
  /** The option's words, an explanation or code. Empty for `read` and for a learner who gives up. */
  answer: Schema.String.check(Schema.isMaxLength(LEARN_ANSWER_MAX_CHARS)),
  /** Said before the answer was checked. A right guess is not yet known. */
  sure: Schema.Boolean,
  hintsUsed: Schema.Number,
  /** Asks to see the solution. */
  gaveUp: Schema.Boolean,
});
export type LearnAnswerInput = typeof LearnAnswerInput.Type;

export const LearnCheck = Schema.Struct({
  name: Schema.String,
  ok: Schema.Boolean,
  detail: Schema.String,
});
export type LearnCheck = typeof LearnCheck.Type;

export const LearnRun = Schema.Struct({
  outcome: Schema.Literals(["passed", "failed", "broken", "timeout"]),
  checks: Schema.Array(LearnCheck),
  /** What the code printed, or why it did not start. */
  output: Schema.String,
  /** How long the code ran, without building it. */
  ms: Schema.Number,
});
export type LearnRun = typeof LearnRun.Type;

export const LearnRunInput = Schema.Struct({
  threadId: ThreadId,
  stepId: Schema.String,
  code: Schema.String.check(Schema.isMaxLength(LEARN_ANSWER_MAX_CHARS)),
  hintsUsed: Schema.Number,
});
export type LearnRunInput = typeof LearnRunInput.Type;

export const LearnRecallInput = Schema.Struct({
  threadId: ThreadId,
  ideaId: LearnIdeaId,
  recallId: Schema.String,
  grade: LearnGrade,
});
export type LearnRecallInput = typeof LearnRecallInput.Type;

export const LearnNoteInput = Schema.Struct({
  /** Without an id it is added; with an id and no text it is forgotten. */
  id: Schema.optional(Schema.String),
  text: Schema.Trim.check(Schema.isMaxLength(LEARN_NOTE_MAX_CHARS)),
});
export type LearnNoteInput = typeof LearnNoteInput.Type;

export class LearnError extends Schema.TaggedError<LearnError>()("LearnError", {
  message: Schema.String,
}) {}
