import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import type { MachineJobs as MachineJobList } from "@t3tools/contracts/machineJobs";
import { CALM_HOST_PRESSURE } from "@t3tools/contracts/resourceTelemetry";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as HostResources from "../resourceTelemetry/HostResources.ts";
import * as ServerSettings from "../serverSettings.ts";
import { jobCommandPath } from "./jobNotes.ts";
import * as MachineJobs from "./MachineJobs.ts";

/** One slot, and the command agents run, for real. */
const withLine = <A, E>(
  body: (line: {
    readonly jobs: MachineJobs.MachineJobs["Service"];
    readonly run: (...args: ReadonlyArray<string>) => Effect.Effect<{
      readonly out: string;
      readonly said: string;
      readonly code: number | null;
    }>;
    /** Waits until the list looks like this. */
    readonly until: (is: (list: MachineJobList) => boolean) => Effect.Effect<MachineJobList>;
  }) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const context = yield* Layer.build(
      MachineJobs.layer.pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            ServerConfig.layerTest(folder, folder),
            ServerSettings.layerTest({ machineJobSlots: 1 }),
            Layer.succeed(HostResources.HostResources, {
              read: Effect.die("not read"),
              pressure: Stream.never,
              readPressure: Effect.succeed(CALM_HOST_PRESSURE),
            }),
            ProcessRunner.layer,
          ),
        ),
      ),
    );
    const jobs = Context.get(context, MachineJobs.MachineJobs);
    const runner = Context.get(context, ProcessRunner.ProcessRunner);
    const { stateDir } = Context.get(context, ServerConfig.ServerConfig);
    return yield* body({
      jobs,
      run: (...args) =>
        runner.run({ command: jobCommandPath(stateDir), args, cwd: folder }).pipe(
          Effect.map(({ stdout, stderr, code }) => ({ out: stdout, said: stderr, code })),
          Effect.orDie,
        ),
      until: (is) =>
        jobs.subscribe().pipe(
          Stream.filter(is),
          Stream.runHead,
          Effect.map((found) => (found._tag === "Some" ? found.value : assert.fail("No list"))),
        ),
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

it.live("runs jobs one after another, in the order the user wants", () =>
  withLine(({ jobs, run, until }) =>
    Effect.gen(function* () {
      const first = yield* Effect.forkChild(run("--name", "First", "sleep 1 && echo one"));
      yield* until((list) => list.jobs.length === 1);
      const second = yield* Effect.forkChild(
        run("--name", "Second", "sh", "-c", "echo two; exit 3"),
      );
      yield* until((list) => list.jobs.length === 2);
      const third = yield* Effect.forkChild(run("--name", "Third", "sleep", "0"));
      const line = yield* until((list) => list.jobs.length === 3);
      assert.deepEqual(
        line.jobs.map(({ title, startedAt }) => [title, startedAt !== null]),
        [
          ["First", true],
          ["Second", false],
          ["Third", false],
        ],
      );
      assert.equal(line.waitsFor, "turn");
      yield* jobs.act({ id: line.jobs[2]!.id, action: "first" });
      const changed = yield* jobs.list;
      assert.deepEqual(
        changed.jobs.map(({ title }) => title),
        ["First", "Third", "Second"],
      );
      const [one, two] = [yield* Fiber.join(first), yield* Fiber.join(second)];
      yield* Fiber.join(third);
      assert.deepEqual([one.out, one.code], ["one\n", 0]);
      assert.deepEqual([two.out, two.code], ["two\n", 3]);
      assert.include(two.said, "waiting: other jobs are running");
      assert.deepEqual((yield* until((list) => list.jobs.length === 0)).jobs, []);
    }),
  ),
);

it.live("holds new jobs, starts one all the same, and stops one with all it started", () =>
  withLine(({ jobs, run, until }) =>
    Effect.gen(function* () {
      yield* jobs.hold(true);
      const job = yield* Effect.forkChild(run("sh -c 'sleep 30; echo late' & wait"));
      const held = yield* until((list) => list.jobs.length === 1 && list.waitsFor !== null);
      assert.equal(held.waitsFor, "held");
      yield* jobs.act({ id: held.jobs[0]!.id, action: "start" });
      yield* until((list) => list.jobs[0]?.startedAt != null);
      yield* jobs.act({ id: held.jobs[0]!.id, action: "stop" });
      const { out, said, code } = yield* Fiber.join(job);
      assert.equal(out, "");
      assert.include(said, "The user stopped this job");
      assert.notEqual(code, 0);
    }),
  ),
);
