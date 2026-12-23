import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { readRunLog } from "./RunLog.ts";

const at = (hour: number) => `2026-04-10T${String(hour).padStart(2, "0")}:00:00.000Z`;

it.layer(SqlitePersistence.layerMemory)("RunLog", (it) => {
  it.effect("lists what ran in the window, oldest first, and who asked for it", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const thread = (id: string, deletedAt: string | null) => sql`
        INSERT INTO orchestration_v2_projection_threads
          (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, deleted_at, payload_json)
        VALUES (${id}, 'p', ${`Title ${id}`}, 'claude', 'full-access', 'default', ${at(0)}, ${at(0)}, ${deletedAt}, ${JSON.stringify(id === "lead" ? { staffRole: "lead" } : {})})
      `;
      const run = (threadId: string, ordinal: number, hour: number, by: object | null) =>
        Effect.gen(function* () {
          const id = `${threadId}-${ordinal}`;
          yield* sql`
            INSERT INTO orchestration_v2_projection_runs
              (run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json)
            VALUES (${id}, ${threadId}, ${ordinal}, 'claude', 'completed', ${at(hour)}, ${at(hour + 1)},
              ${JSON.stringify({ userMessageId: `m-${id}`, startedAt: by === null ? null : at(hour) })})
          `;
          yield* sql`
            INSERT INTO orchestration_v2_projection_messages
              (message_id, thread_id, run_id, role, streaming, created_at, updated_at, payload_json)
            VALUES (${`m-${id}`}, ${threadId}, ${id}, 'user', 0, ${at(hour)}, ${at(hour)}, ${JSON.stringify(by ?? {})})
          `;
        });
      yield* thread("work", null);
      yield* thread("lead", null);
      yield* thread("gone", at(9));
      yield* run("work", 1, 2, {});
      yield* run("work", 2, 8, { createdBy: "agent" });
      yield* run("lead", 1, 6, { createdBy: "user" });
      yield* run("lead", 2, 7, { scheduledTaskId: "daily" });
      yield* run("work", 3, 9, null);
      yield* run("gone", 1, 6, {});
      const { runs } = yield* readRunLog(sql, {
        since: at(5),
        until: at(20),
      });
      expect(runs.map(({ runId, staffRole, byUser }) => [runId, staffRole, byUser])).toEqual([
        ["lead-1", "lead", true],
        ["lead-2", "lead", false],
        ["work-2", null, false],
      ]);
      expect(runs[2]).toMatchObject({ title: "Title work", startedAt: at(8), completedAt: at(9) });
    }),
  );
});
