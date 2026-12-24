import { type AllyError, findAlly } from "@t3tools/contracts/ally";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";

import * as Allies from "../../../ally/Allies.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { readCaller } from "../../threadAccess.ts";
import { AllyToolkit } from "./tools.ts";

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });
const toFailure = (error: AllyError) => invalid(error.message);

const handlers = {
  t3_ally_send: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller } = yield* readCaller();
      // One voice per user: a worker that read something hostile cannot write to other people.
      if (caller?.staffRole !== "chief")
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Only the Chief of Staff thread writes to allies.",
        });
      const allies = yield* Allies.Allies;
      const linked = (yield* allies.list.pipe(Effect.mapError(toFailure))).allies.filter(
        (ally) => ally.status === "connected",
      );
      const wanted = input.ally.trim().toLowerCase();
      const byId = findAlly(linked, input.ally.trim());
      const matches =
        byId === undefined ? linked.filter((ally) => ally.name?.toLowerCase() === wanted) : [byId];
      const [ally] = matches;
      if (ally === undefined || matches.length > 1)
        return yield* invalid(
          linked.length === 0
            ? "The user is not linked with anyone yet. They can invite someone from the crew rail."
            : `${matches.length > 1 ? "Several people have that name. Use an id" : "Nobody by that name is linked"}: ${linked.map(({ id, name }) => `${name} (${id})`).join(", ")}.`,
        );
      const { messageId, held } = yield* allies
        .send({
          allyId: ally.id,
          author: "chief",
          text: input.message,
          replyTo: input.replyTo,
        })
        .pipe(Effect.mapError(toFailure));
      return {
        allyId: ally.id,
        messageId,
        next:
          held === undefined
            ? "On its way. End your turn: an answer arrives here as a message, maybe much later."
            : `Not sent: the user has to allow it first. ${held} They see it on ${ally.name}'s page with a button to send it. Tell them so in one line and end your turn. Do not reword it to get it through.`,
      };
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof AllyToolkit.tools>;

export const layer = McpToolAccess.toLayer(AllyToolkit, handlers);
