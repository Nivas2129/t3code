import { TrimmedNonEmptyString } from "@t3tools/contracts/baseSchemas";
import {
  LEARN_NOTE_MAX_CHARS,
  LearnGrade,
  LearnIdeaId,
  LearnLanguage,
  LearnSource,
} from "@t3tools/contracts/learn";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import { HTML_RENDER_LAYOUT_GUIDE, HTML_RENDER_THEME_GUIDE } from "@t3tools/shared/htmlRender";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as HtmlRender from "../../../htmlRender/HtmlRender.ts";
import * as Learn from "../../../learn/Learn.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

// Not `TrimmedNonEmptyString`: what describes a field after a transformation never reaches the model.
const text = (max: number) => Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(max));

const StateTool = Tool.make("t3_learn_state", {
  description:
    "Teacher only. The goal, the map with how each idea stands, the last steps with their results, what is known about the learner, the sources read for this subject with what they say, and what is on the board. Read it first whenever you don't remember the lesson.",
  // No `parameters`: an empty struct is not a valid tool schema.
  success: Schema.Struct({ state: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Learn.Learn,
  ],
})
  .annotate(Tool.Title, "Look up how the lesson stands")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Meta, { "anthropic/alwaysLoad": true })
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromAllButTeachers);

const PlanTool = Tool.make("t3_learn_plan", {
  description:
    "Teacher only. Draws the learner's map: the ideas between where they are and their goal, as stars that light up once known. 5 to 12 ideas, each one thing to understand or do, not a chapter. Call it once early on, and again when you find that a step was missing or not needed; it replaces the map, and what they know stays known under the same id.",
  parameters: Schema.Struct({
    title: text(60).annotate({ description: "The subject, in a few plain words." }),
    goal: text(200).annotate({
      description: "What they will be able to do at the end, that they can't now.",
    }),
    ideas: Schema.Array(
      Schema.Struct({
        id: LearnIdeaId.annotate({ description: "Short, kebab-case, kept for good." }),
        title: text(48),
        why: text(140).annotate({ description: "What it is good for, in one plain line." }),
        after: Schema.Array(LearnIdeaId).annotate({ description: "Ids of ideas it builds on." }),
      }),
    ).check(Schema.isMinLength(2), Schema.isMaxLength(24)),
  }),
  success: Schema.Struct({ state: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Learn.Learn,
  ],
})
  .annotate(Tool.Title, "Draw the learner's map")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Meta, { "anthropic/alwaysLoad": true })
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromAllButTeachers);

const Ask = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("read") }).annotate({
    description: "Theory, with nothing to answer. Opens every idea.",
  }),
  Schema.Struct({
    kind: Schema.Literal("choose"),
    options: Schema.Array(
      Schema.Struct({
        text: text(300),
        right: Schema.Boolean,
        why: text(500).annotate({
          description:
            "Shown after they chose this one. For a wrong one: what someone who picks it believes, and the fact that breaks it.",
        }),
      }),
    ).check(Schema.isMinLength(2), Schema.isMaxLength(5)),
  }),
  Schema.Struct({
    kind: Schema.Literal("explain"),
    lookFor: text(600).annotate({
      description: "What a good answer has in it. You get it back with their words to judge.",
    }),
  }),
  Schema.Struct({
    kind: Schema.Literal("code"),
    language: LearnLanguage,
    starter: Schema.String.check(Schema.isMaxLength(12_000)).annotate({
      description: "What they start from. It must fail the checks.",
    }),
    tests: text(20_000).annotate({
      description:
        "A program that checks their file. Print a line per check: `ok NAME`, or `not ok NAME | input, what came out, what should have`. python: `from solution import f`. javascript: `import { f } from './solution.mjs'`. typescript: the same from './solution.ts'. c and cpp: `#include \"solution.c\"` or `\"solution.cpp\"`. go: both files are `package main`, yours has main. rust: `mod solution;`. Test the edges and, where speed is the point, a big input. 10 seconds in all.",
    }),
    solution: text(12_000).annotate({
      description: "Yours. It is run against the checks before the step is shown.",
    }),
    optimize: Schema.optional(Schema.Boolean).annotate({
      description:
        "c and cpp: full speed, for timing. Otherwise memory mistakes are caught and reported.",
    }),
  }),
]);

const Page = Schema.Struct({
  title: text(80),
  html: text(200_000).annotate({
    description: `A full HTML document they can play with: sliders, buttons, steps to walk through. One idea, big and calm, usable at once, no intro text. Inline everything. ${HTML_RENDER_LAYOUT_GUIDE} ${HTML_RENDER_THEME_GUIDE}`,
  }),
});

const ShowTool = Tool.make("t3_learn_show", {
  description:
    "Teacher only. Puts the next step on the learner's board, or up to three that follow from each other. They do one at a time; you hear from them after the last, or at once when one goes wrong, needs your eyes or they give up. Replaces every step they have not done yet, unless `behind` is set. Each step is about one thing. Code steps are tried out first, and refused when your solution fails.",
  parameters: Schema.Struct({
    steps: Schema.Array(
      Schema.Struct({
        idea: Schema.optional(LearnIdeaId).annotate({
          description: "Id of the idea on the map it is about. Leave out for a first question.",
        }),
        title: text(70).annotate({ description: "What it is about, without the answer." }),
        body: text(12_000).annotate({
          description:
            "Markdown. To `read`: 400 to 900 words under a few `##` headings that say something, with links to the sources it rests on. For the rest: under 120 words besides code, ending in the question or task itself. Tables, fenced code, ```mermaid``` and $math$ work.",
        }),
        page: Schema.optional(Page).annotate({
          description: "For what moves, scales or has many states. Not for decoration.",
        }),
        ask: Ask,
        hints: Schema.optional(Schema.Array(text(400)).check(Schema.isMaxLength(3))).annotate({
          description:
            "First where to look, then the idea, then nearly the answer. They open one at a time.",
        }),
      }),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(3)),
    behind: Schema.optional(Schema.Boolean).annotate({
      description: "Keep what is on the board and put these behind it.",
    }),
  }),
  success: Schema.Struct({ state: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Learn.Learn,
    HtmlRender.HtmlRender,
  ],
})
  .annotate(Tool.Title, "Put a step on the board")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Meta, { "anthropic/alwaysLoad": true })
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromAllButTeachers);

const MarkTool = Tool.make("t3_learn_mark", {
  description:
    "Teacher only. Records what you found out. `explained`: your answer to their explanation, shown under it. `known`: they used an idea in a new situation without help, so its star lights up, and the app asks them again before they forget. `note`: a lasting fact about the learner, for every later subject.",
  parameters: Schema.Struct({
    explained: Schema.optional(
      Schema.Struct({
        verdict: Schema.Literals(["right", "partly", "wrong"]),
        say: text(700).annotate({
          description:
            "To them: what holds, then exactly what is missing or false, in their own terms. If your next step asks about it again, don't give it away.",
        }),
      }),
    ),
    known: Schema.optional(
      Schema.Struct({
        idea: LearnIdeaId,
        grade: LearnGrade.annotate({
          description:
            "good: used it unaided. easy: knew it before, as their first answers show. hard: got there with help. again: a known one that is gone.",
        }),
        recall: Schema.Array(
          Schema.Struct({
            question: text(400).annotate({
              description:
                "Clear weeks later without this lesson, answered in a sentence or two. Ask why, when or what happens if, not for a definition.",
            }),
            answer: text(600),
          }),
        ).check(Schema.isMaxLength(4)),
      }),
    ),
    note: Schema.optional(
      Schema.Struct({
        text: text(LEARN_NOTE_MAX_CHARS).annotate({
          description:
            "What they know, mix up, like or aim for, such as 'Fluent in C, new to threads'. Never a password, and nothing about this one step.",
        }),
        replaces: Schema.optional(TrimmedNonEmptyString).annotate({
          description: "The [id] of the note it corrects.",
        }),
      }),
    ),
  }),
  success: Schema.Struct({ state: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Learn.Learn,
  ],
})
  .annotate(Tool.Title, "Record what the learner knows")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Meta, { "anthropic/alwaysLoad": true })
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromAllButTeachers);

const SourceTool = Tool.make("t3_learn_source", {
  description:
    "Reader only. Saves one source you have opened and read, and shows it to the learner and their teacher at once. Saving the same address again replaces it. Gives back the learner's map as it is now.",
  parameters: Schema.Struct({
    title: text(200),
    by: text(120).annotate({
      description: "Who wrote it, and where: 'Ongaro and Ousterhout, USENIX ATC'.",
    }),
    year: Schema.NullOr(Schema.Int).annotate({ description: "null when the page doesn't say." }),
    kind: LearnSource.fields.kind,
    url: LearnSource.fields.url.annotate({ description: "The address you read it at." }),
    gist: text(400).annotate({
      description: "What it is and why it is worth this learner's time, in one or two sentences.",
    }),
    points: Schema.Array(text(500)).check(Schema.isMinLength(3), Schema.isMaxLength(10)).annotate({
      description:
        "What a good engineer would underline, in your own words, each clear without the rest: how it works, numbers with their unit and conditions, a decision and its reason, what went wrong, a limit. Never 'the post discusses'.",
    }),
    part: text(240).annotate({
      description:
        "What to read in the original, and why there: 'Section 5.4: why old terms can't commit'.",
    }),
    idea: Schema.optional(LearnIdeaId).annotate({
      description: "Id of the idea on the map it helps with most.",
    }),
  }),
  success: Schema.Struct({ state: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Learn.Learn,
  ],
})
  .annotate(Tool.Title, "Save a source")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Meta, { "anthropic/alwaysLoad": true })
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromAllButReaders);

const DigestTool = Tool.make("t3_learn_digest", {
  description:
    "Reader only. What all saved sources say together, shown above them. Call it once you are through, and again after you added more; it replaces the last one.",
  parameters: Schema.Struct({
    digest: text(5_000).annotate({
      description:
        "Markdown, 200 to 450 words: what they agree on, where they disagree and why, what changed over the years, what is still open. Name a source by linking it. Close with the order to read them in, if they read only three.",
    }),
  }),
  success: Schema.Struct({ state: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Learn.Learn,
  ],
})
  .annotate(Tool.Title, "Sum up the sources")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Meta, { "anthropic/alwaysLoad": true })
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromAllButReaders);

export const LearnToolkit = Toolkit.make(
  StateTool,
  PlanTool,
  ShowTool,
  MarkTool,
  SourceTool,
  DigestTool,
);
