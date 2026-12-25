import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { notebookText } from "@t3tools/shared/chiefNotebook";
import * as Effect from "effect/Effect";

import type * as ServerSettings from "../serverSettings.ts";

/**
 * A chief's notebook as a turn or steer sends it. The adapter leaves it out unless it changed or a
 * compaction took it, so it costs next to nothing and still can't be forgotten. The role's
 * instructions name the key.
 */
export const forProvider = (
  serverSettings: ServerSettings.ServerSettingsService["Service"],
  threadId: ThreadId,
) =>
  serverSettings.getSettings.pipe(
    Effect.map(({ chiefNotes }) => {
      const notes = chiefNotes[threadId];
      return notes === undefined ? [] : [{ key: "notebook", text: notebookText(notes) }];
    }),
    Effect.catch((cause) =>
      Effect.logWarning("Failed to read the notebook.", { cause }).pipe(Effect.as([])),
    ),
  );
