import * as NodeNet from "node:net";
import * as NodeOS from "node:os";

import { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type MachineJobActInput,
  MachineJobError,
  type MachineJobs as MachineJobList,
  type MachineJobWait,
} from "@t3tools/contracts/machineJobs";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveNodeExecutable } from "@t3tools/shared/nodeRuntime";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import { rawAsset } from "../rawAsset.ts";
import * as HostResources from "../resourceTelemetry/HostResources.ts";
import * as ServerSettings from "../serverSettings.ts";
import { jobCommandPath } from "./jobNotes.ts";
import { automaticSlots, waitReason } from "./jobTurns.ts";

/** The kernel cuts longer ones off. */
const SOCKET_PATH_MAX = 100;
const HELLO_MAX_CHARS = 1_000_000;
const COMMAND_SHOWN_CHARS = 400;

const Hello = Schema.fromJsonString(
  Schema.Struct({
    title: Schema.String,
    command: Schema.String,
    cwd: Schema.String,
    threadId: Schema.NullOr(Schema.String),
    /** It runs already: T3 Code restarted under it. */
    running: Schema.Boolean,
  }),
);
const decodeHello = Schema.decodeUnknownOption(Hello);

interface Entry {
  readonly id: string;
  readonly hello: typeof Hello.Type;
  readonly askedMs: number;
  startedMs: number | null;
  /** The user wants it to run whatever the computer does. */
  now: boolean;
  readonly tell: (message: object) => void;
}

/** A command in one word or two, for a job its agent gave no name. */
function titleOf({ title, command }: typeof Hello.Type): string {
  if (title.trim() !== "") return title.trim().slice(0, 80);
  const last = command.split(/&&|;|\n/).findLast((part) => part.trim() !== "") ?? command;
  return last.trim().slice(0, 80);
}

/**
 * Builds and tests of every agent on this computer, one after another. An agent runs a heavy
 * command through a launcher that holds a connection here for as long as it waits and runs, so a
 * job that dies in any way leaves the line by itself.
 */
export class MachineJobs extends Context.Service<
  MachineJobs,
  {
    readonly list: Effect.Effect<MachineJobList>;
    readonly subscribe: () => Stream.Stream<MachineJobList>;
    readonly act: (input: MachineJobActInput) => Effect.Effect<void, MachineJobError>;
    readonly hold: (held: boolean) => Effect.Effect<void, MachineJobError>;
  }
>()("t3/jobs/MachineJobs") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const settings = yield* ServerSettings.ServerSettingsService;
  const resources = yield* HostResources.HostResources;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const context = yield* Effect.context<never>();
  const runFork = Effect.runForkWith(context);
  const changes = yield* PubSub.unbounded<void>();
  const taking = yield* Semaphore.make(1);
  const slotsHere = automaticSlots({
    cores: NodeOS.availableParallelism(),
    memoryBytes: NodeOS.totalmem(),
  });

  let entries: ReadonlyArray<Entry> = [];
  let held = false;
  let waitsFor: MachineJobWait | null = null;
  let lastStartMs = 0;
  let count = 0;

  const iso = (ms: number) => DateTime.formatIso(DateTime.makeUnsafe(ms));
  const running = () => entries.filter(({ startedMs }) => startedMs !== null);
  const waiting = () => entries.filter(({ startedMs }) => startedMs === null);
  const list = Effect.sync((): MachineJobList => ({
    held,
    waitsFor: waiting().length === 0 ? null : waitsFor,
    jobs: [...running(), ...waiting()].map(({ id, hello, askedMs, startedMs }) => ({
      id,
      threadId: hello.threadId === null ? null : ThreadId.make(hello.threadId),
      title: titleOf(hello),
      command: hello.command.slice(0, COMMAND_SHOWN_CHARS),
      cwd: hello.cwd,
      askedAt: iso(askedMs),
      startedAt: startedMs === null ? null : iso(startedMs),
    })),
  }));
  const changed = PubSub.publish(changes, undefined);

  const start = (entry: Entry, now: number) => {
    entry.startedMs = now;
    lastStartMs = now;
    entry.tell({ go: true });
  };

  /** Lets in whoever can go, and tells the others what they wait for. */
  const takeTurns = Effect.gen(function* () {
    const current = yield* settings.getSettings.pipe(Effect.option);
    const slots =
      Option.match(current, {
        onNone: () => null,
        onSome: ({ machineJobSlots }) => machineJobSlots,
      }) ?? slotsHere;
    held = Option.match(current, {
      onNone: () => held,
      onSome: ({ machineJobsHeld }) => machineJobsHeld,
    });
    const now = yield* Clock.currentTimeMillis;
    for (const entry of waiting()) if (entry.now) start(entry, now);
    waitsFor = null;
    while (waiting().length > 0 && waitsFor === null) {
      const next = waiting()[0]!;
      waitsFor = waitReason({
        held,
        running: running().length,
        slots,
        pressure: yield* resources.readPressure,
        sinceStartMs: now - lastStartMs,
        waitedMs: now - next.askedMs,
      });
      // It may have left while the computer was looked at.
      if (waitsFor === null && entries.includes(next)) start(next, now);
    }
    if (waitsFor !== null)
      for (const [ahead, entry] of waiting().entries()) entry.tell({ wait: waitsFor, ahead });
    yield* changed;
  }).pipe(taking.withPermits(1));

  const leave = (entry: Entry) => {
    entries = entries.filter((other) => other !== entry);
    runFork(takeTurns);
  };

  const join = (socket: NodeNet.Socket) => {
    let entry: Entry | null = null;
    let text = "";
    socket.setEncoding("utf8");
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      if (entry !== null) leave(entry);
    });
    socket.on("data", (chunk: string) => {
      if (entry !== null) return;
      text += chunk;
      if (text.length > HELLO_MAX_CHARS) return socket.destroy();
      if (!text.includes("\n")) return;
      const hello = Option.getOrNull(decodeHello(text.slice(0, text.indexOf("\n"))));
      if (hello === null) return socket.destroy();
      runFork(
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          if (socket.destroyed) return;
          entry = {
            id: String(++count),
            hello,
            askedMs: now,
            startedMs: hello.running ? now : null,
            now: false,
            tell: (message) => {
              if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
            },
          };
          entries = [...entries, entry];
          yield* takeTurns;
        }),
      );
    });
  };

  const open = Effect.gen(function* () {
    const command = jobCommandPath(config.stateDir);
    const directory = path.dirname(command);
    yield* fs.makeDirectory(directory, { recursive: true, mode: 0o700 });
    const inside = path.join(directory, "line.sock");
    // Another copy of the app has another folder, and so another name.
    const socketPath =
      inside.length <= SOCKET_PATH_MAX
        ? inside
        : path.join(yield* fs.makeTempDirectoryScoped({ prefix: "t3-jobs-" }), "line.sock");
    yield* fs.remove(socketPath, { force: true });
    yield* Effect.acquireRelease(
      Effect.callback<NodeNet.Server, MachineJobError>((resume) => {
        const server = NodeNet.createServer(join);
        server.once("error", (cause) =>
          resume(Effect.fail(new MachineJobError({ detail: cause.message }))),
        );
        server.listen(socketPath, () => resume(Effect.succeed(server)));
      }),
      (server) => Effect.sync(() => server.close()),
    );
    yield* fs.chmod(socketPath, 0o600);
    const node = yield* resolveNodeExecutable("Taking turns with builds");
    const launcher = path.join(directory, "job-launcher.mjs");
    yield* fs.writeFileString(
      launcher,
      rawAsset("jobs/jobLauncher.raw.mjs").replace("__options__", () =>
        JSON.stringify({ socketPath }),
      ),
    );
    const quote = (value: string) => `'${value.replaceAll("'", "'\"'\"'")}'`;
    yield* fs.writeFileString(
      command,
      `#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec ${quote(node)} ${quote(launcher)} "$@"\n`,
    );
    yield* fs.chmod(command, 0o755);
    // The computer calms down, and jobs settle, without anything here being told.
    yield* Effect.suspend(() => (waiting().length === 0 ? Effect.void : takeTurns)).pipe(
      Effect.repeat(Schedule.spaced("3 seconds")),
      Effect.forkScoped,
    );
    yield* settings.streamChanges.pipe(
      Stream.map(({ machineJobSlots, machineJobsHeld }) => `${machineJobSlots} ${machineJobsHeld}`),
      Stream.changes,
      Stream.runForEach(() => takeTurns),
      Effect.forkScoped,
    );
  });
  // Without it, agents run their commands right away, as they always could.
  if (platform !== "win32")
    yield* open.pipe(
      Effect.catch((cause) => Effect.logWarning("Builds cannot take turns", { cause })),
    );

  return MachineJobs.of({
    list,
    subscribe: () =>
      Stream.unwrap(
        Effect.gen(function* () {
          const subscription = yield* PubSub.subscribe(changes);
          return Stream.concat(
            Stream.fromEffect(list),
            Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => list)),
          );
        }),
      ),
    act: Effect.fn("MachineJobs.act")(function* ({ id, action }) {
      const entry = entries.find((other) => other.id === id);
      if (entry === undefined)
        return yield* new MachineJobError({ detail: "This job is over already." });
      if (action === "stop") return entry.tell({ stop: true });
      if (entry.startedMs !== null) return;
      if (action === "start") entry.now = true;
      else entries = [...running(), entry, ...waiting().filter((other) => other !== entry)];
      yield* takeTurns;
    }),
    hold: Effect.fn("MachineJobs.hold")(function* (machineJobsHeld) {
      yield* settings
        .updateSettings({ machineJobsHeld })
        .pipe(Effect.mapError((cause) => new MachineJobError({ detail: cause.message })));
      yield* takeTurns;
    }),
  });
});

export const layer = Layer.effect(MachineJobs, make);
