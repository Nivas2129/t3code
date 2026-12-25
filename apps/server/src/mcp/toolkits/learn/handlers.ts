import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { LearnPage } from "@t3tools/contracts/learn";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";

import * as HtmlRender from "../../../htmlRender/HtmlRender.ts";
import * as Learn from "../../../learn/Learn.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { readCaller } from "../../threadAccess.ts";
import { LearnToolkit } from "./tools.ts";

const invalid = (cause: { readonly message: string }) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message: cause.message });

const teacher = Effect.fn("LearnToolkit.teacher")(function* () {
  const { caller } = yield* readCaller();
  if (caller?.staffRole !== "teacher")
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "Only the teacher of a subject on the Learn page has a board.",
    });
  return { threadId: caller.id, learn: yield* Learn.Learn };
});

const reader = Effect.fn("LearnToolkit.reader")(function* () {
  const { caller } = yield* readCaller();
  if (caller?.staffRole !== "reader")
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "Only whoever reads for a subject on the Learn page saves its sources.",
    });
  return { readerId: caller.id, learn: yield* Learn.Learn };
});

/** Without a browser to try a page in, it is shown at this height, which the frame corrects. */
const untried = () => Effect.succeed({ contentHeight: 420, consoleMessages: [] });

/** Tried out before anyone sees it: a page that throws teaches nothing. */
const publishPage = Effect.fn("LearnToolkit.publishPage")(function* (
  threadId: ThreadId,
  page: { readonly title: string; readonly html: string },
) {
  const htmlRender = yield* HtmlRender.HtmlRender;
  const source = { html: page.html, threadId, localImages: false };
  const { contentHeight, consoleMessages } = yield* htmlRender.preview(source).pipe(
    Effect.catchTags({
      PreviewBrowserInstallError: untried,
      PreviewBrowserInstallingError: untried,
      PreviewBrowserUnsupportedError: untried,
    }),
    Effect.mapError(invalid),
  );
  const errors = consoleMessages.filter(({ level }) => level === "error");
  if (errors.length > 0)
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: `The page "${page.title}" has errors, so nothing went on the board:\n${errors.map(({ text }) => text).join("\n")}`,
    });
  const published: LearnPage = yield* htmlRender
    .publish({ ...source, title: page.title, height: contentHeight })
    .pipe(Effect.mapError(invalid));
  return published;
});

const handlers = {
  t3_learn_state: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const { threadId, learn } = yield* teacher();
      return { state: yield* learn.standing(threadId).pipe(Effect.mapError(invalid)) };
    }),
  ),
  t3_learn_plan: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { threadId, learn } = yield* teacher();
      return { state: yield* learn.plan(threadId, input).pipe(Effect.mapError(invalid)) };
    }),
  ),
  t3_learn_show: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { threadId, learn } = yield* teacher();
      const steps = yield* Effect.forEach(input.steps, (step) =>
        Effect.gen(function* () {
          return {
            ideaId: step.idea ?? null,
            title: step.title,
            body: step.body,
            page: step.page === undefined ? null : yield* publishPage(threadId, step.page),
            hints: step.hints ?? [],
            ask:
              step.ask.kind === "code"
                ? { ...step.ask, optimize: step.ask.optimize ?? false }
                : step.ask,
          };
        }),
      );
      const state = yield* learn
        .show(threadId, steps, input.behind === true ? "behind" : "instead")
        .pipe(Effect.mapError(invalid));
      return { state };
    }),
  ),
  t3_learn_mark: McpToolAccess.actsAsCaller(({ explained, known, note }) =>
    Effect.gen(function* () {
      const { threadId, learn } = yield* teacher();
      const state = yield* learn
        .mark(threadId, {
          explained,
          known: known && { ideaId: known.idea, grade: known.grade, recall: known.recall },
          note: note && { text: note.text, replaces: note.replaces },
        })
        .pipe(Effect.mapError(invalid));
      return { state };
    }),
  ),
  t3_learn_source: McpToolAccess.actsAsCaller(({ idea, ...source }) =>
    Effect.gen(function* () {
      const { readerId, learn } = yield* reader();
      const state = yield* learn
        .addSource(readerId, { ...source, ideaId: idea ?? null })
        .pipe(Effect.mapError(invalid));
      return { state };
    }),
  ),
  t3_learn_digest: McpToolAccess.actsAsCaller(({ digest }) =>
    Effect.gen(function* () {
      const { readerId, learn } = yield* reader();
      return { state: yield* learn.sumUp(readerId, digest).pipe(Effect.mapError(invalid)) };
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof LearnToolkit.tools>;

export const layer = McpToolAccess.toLayer(LearnToolkit, handlers);
