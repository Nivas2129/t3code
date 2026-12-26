import * as NodeChildProcess from "node:child_process";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";

// T3 Code writes the options in. Agents run a heavy command through this; it waits for its turn.
const { socketPath } = __options__;
const RETRY_MS = 1_000;
const RETRIES = 30;
const WORDS = {
  held: "the user put new jobs on hold",
  turn: "other jobs are running",
  disk: "the disk is almost full",
  memory: "the computer is short of memory",
  busy: "the computer is busy",
};

const args = process.argv.slice(2);
let title = "";
if (args[0] === "--name") title = args.splice(0, 2)[1] ?? "";
if (args[0] === "--") args.shift();
if (args.length === 0) {
  console.error('Usage: job [--name "Web tests"] command...   or   job "one && whole | line"');
  process.exit(2);
}
const say = (text) => process.stderr.write(`[job] ${text}\n`);
const line = args.length === 1 ? args[0] : null;
const askedAt = Date.now();

let child = null;
let settled = false;
let said = "";
let tries = 0;
let asked = false;

/** Every process under this one: a shell or package manager starts the real work as its own child. */
function descendants() {
  const { stdout } = NodeChildProcess.spawnSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" });
  const children = new Map();
  for (const row of (stdout ?? "").split("\n")) {
    const [pid, parent] = row.trim().split(/\s+/).map(Number);
    if (pid) children.set(parent, [...(children.get(parent) ?? []), pid]);
  }
  const found = [];
  const pending = child?.pid ? [child.pid] : [];
  while (pending.length > 0) {
    const pid = pending.pop();
    found.push(pid);
    pending.push(...(children.get(pid) ?? []));
  }
  return found;
}

function end(signal) {
  for (const pid of descendants()) {
    try {
      process.kill(pid, signal);
    } catch {
      // It ended by itself.
    }
  }
}

function stop(code) {
  if (child === null) process.exit(code);
  settled = true;
  end("SIGTERM");
  setTimeout(() => end("SIGKILL"), 5_000).unref();
}

function start() {
  if (child !== null) return;
  const waited = Math.round((Date.now() - askedAt) / 1_000);
  if (waited >= 2) say(`started after ${waited} s`);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    NodeOS.setPriority(10);
  } catch {
    // Only politeness.
  }
  const options = { stdio: "inherit", env };
  child =
    line !== null && /[\s;&|<>$*(]/.test(line)
      ? NodeChildProcess.spawn(process.env.SHELL || "/bin/sh", ["-c", line], options)
      : NodeChildProcess.spawn(args[0], args.slice(1), options);
  child.on("error", (error) => {
    say(error.code === "ENOENT" ? `command not found: ${args[0]}` : error.message);
    process.exit(127);
  });
  child.on("exit", (code, signal) => process.exit(code ?? (signal === "SIGKILL" ? 137 : 143)));
}

function connect() {
  const socket = NodeNet.connect(socketPath);
  let rest = "";
  socket.on("connect", () => {
    tries = 0;
    asked = true;
    socket.write(
      `${JSON.stringify({
        title,
        command: args.join(" "),
        cwd: process.cwd(),
        threadId: process.env.T3CODE_THREAD_ID ?? null,
        running: child !== null,
      })}\n`,
    );
  });
  socket.on("data", (chunk) => {
    rest += chunk;
    const rows = rest.split("\n");
    rest = rows.pop() ?? "";
    for (const row of rows) {
      const message = JSON.parse(row);
      if (message.go) start();
      else if (message.stop) {
        say("The user stopped this job in T3 Code. Don't start it again unless they ask for it.");
        stop(130);
      } else if (message.wait && child === null) {
        const ahead = message.ahead > 0 ? `, ${message.ahead} ahead in line` : "";
        const text = `waiting: ${WORDS[message.wait] ?? message.wait}${ahead}`;
        if (text !== said) say(text);
        said = text;
      }
    }
  });
  socket.on("error", () => {});
  socket.on("close", () => {
    if (settled) return;
    // T3 Code is not running, so there is no line to stand in.
    if (!asked) return start();
    if (++tries <= RETRIES) setTimeout(connect, RETRY_MS);
    else start();
  });
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop(130));
connect();
