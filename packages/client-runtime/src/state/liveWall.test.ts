import { expect, it } from "vite-plus/test";

import type { CrewFloor } from "./crewFloor.ts";
import { resolveLiveWall } from "./liveWall.ts";
import type { EnvironmentThreadShell } from "./models.ts";

const thread = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    projectId: id[0],
    createdAt: id,
    archivedAt: null,
    latestRun: null,
    source: {},
    ...over,
  }) as unknown as EnvironmentThreadShell;
const finished = (at: string) => ({ latestRun: { runId: `run-${at}`, completedAt: at } });
const lead = { source: { staffRole: "lead" } };

it("shows the work itself, keeps what finished while watching, and holds every place", () => {
  const since = Date.parse("2026-04-10T12:00:00.000Z");
  const threads = [
    thread("b-lead", { ...lead, ...finished("2026-04-10T12:06:00.000Z") }),
    thread("b-worker", finished("2026-04-10T12:05:00.000Z")),
    thread("c-old", finished("2026-04-10T11:00:00.000Z")),
    thread("d-chief", {
      source: { staffRole: "chief" },
      ...finished("2026-04-10T12:07:00.000Z"),
    }),
  ];
  const line = (kind: string, of: EnvironmentThreadShell) => ({ kind, thread: of });
  const floor = {
    stations: {
      needs: [{ lines: [line("needs", thread("e-asks")), line("working", thread("e-asks"))] }],
      working: [
        { lines: [line("working", thread("a-lead", lead)), line("working", thread("a-worker"))] },
        { lines: [line("working", thread("f-lead", lead))] },
      ],
      done: [],
      asleep: [],
    },
  } as unknown as CrewFloor;
  const shown = (putAway: ReadonlyArray<string>) =>
    resolveLiveWall(floor, threads, { since, putAway: new Set(putAway) }).map(
      ({ kind, thread: { id } }) => `${id} ${kind}`,
    );
  expect(shown([])).toEqual([
    "a-worker working",
    "b-worker done",
    "e-asks needs",
    "f-lead working",
  ]);
  // Its lead does not come up in its place.
  expect(shown(["run-2026-04-10T12:05:00.000Z"])).toEqual([
    "a-worker working",
    "e-asks needs",
    "f-lead working",
  ]);
});
