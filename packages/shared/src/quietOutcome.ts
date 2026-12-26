/**
 * How a call ended that its provider reports as failed although nothing went wrong:
 * `nothing` when it looked for something that is not there, `no` when it answered a yes-or-no
 * question with no, `blocked` when a rule of the user stopped it before it ran.
 */
export type QuietOutcome = "nothing" | "no" | "blocked";

const BLOCKED =
  /^(?:Error: )?(?:PreToolUse:\S+ hook (?:error|blocked)\b|Blocked by the user's rule)/;
const MISSING = /no such file or directory|does not exist/i;

const LOOKS_FOR = new Set(["grep", "egrep", "fgrep", "rg", "ag", "ack", "pgrep", "lsof"]);
const LOOKS_UP = new Set(["which", "command", "type", "whence", "where"]);
const COMPARES = new Set(["diff", "cmp", "test", "[", "[["]);
/** These exit with 1 for a file that is not there and for real trouble alike. */
const READS = new Set(["ls", "cat", "head", "tail", "wc", "stat", "file", "du", "sed", "readlink"]);
/** Steps that do not fail in practice, so the exit code is that of a later one. */
const LEADS_IN = new Set(["cd", "echo", "printf", "export", "true", ":", "sleep", "date"]);

const QUOTED = /\\[\s\S]|'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g;
/** Anything that makes it unclear whose exit code this is. */
const UNCLEAR = /[(){}`]|<<|\bexit\b|\berrexit\b|\bpipefail\b|\bset\s+-\w*e/;

/** The program and first arguments of one step, without variables set for it. */
function words(step: string): ReadonlyArray<string> {
  const all = step.trim().split(/\s+/);
  const first = all.findIndex((word) => !/^\w+=/.test(word));
  return first === -1 ? [] : all.slice(first);
}

const nameOf = (step: string) => words(step)[0]?.replace(/^.*\//, "") ?? "";

/** The step whose exit code the shell returned, or null when that cannot be told. */
function lastStep(command: string): string | null {
  const bare = command.replace(QUOTED, (text) => (text === "\\\n" ? " " : "_".repeat(text.length)));
  if (UNCLEAR.test(bare)) return null;
  const statement = bare
    .split(/;|\n/)
    .map((part) => part.trim())
    .filter((part) => part !== "" && !part.startsWith("#"))
    .at(-1);
  if (statement === undefined || /(?:^|[^>&\d])&\s*$/.test(statement)) return null;
  const chain = statement.split(/&&|\|\|/).map((part) => part.split("|").at(-1) ?? "");
  const last = chain.pop() ?? "";
  // An earlier step that failed would have ended the chain with its own exit code.
  return chain.every((step) => LEADS_IN.has(nameOf(step)) || outcomeOf(step, "") !== null)
    ? last
    : null;
}

function outcomeOf(step: string, output: string): QuietOutcome | null {
  const name = nameOf(step);
  if (LOOKS_FOR.has(name) || LOOKS_UP.has(name)) return "nothing";
  if (COMPARES.has(name)) return "no";
  if (name === "git") {
    const [, verb = ""] = words(step.replace(/\s-C\s+\S+/g, ""));
    if (verb === "grep" || verb === "check-ignore") return "nothing";
    if (verb === "diff" || verb === "merge-base") return "no";
    return null;
  }
  return READS.has(name) && MISSING.test(output) ? "nothing" : null;
}

/** Null for a call that really failed, or whose failure cannot be told apart from a real one. */
export function quietOutcome(call: {
  readonly command?: string | undefined;
  readonly exitCode?: number | undefined;
  readonly output: string;
}): QuietOutcome | null {
  if (BLOCKED.test(call.output.trimStart())) return "blocked";
  if (call.command === undefined || call.exitCode !== 1) return null;
  const step = lastStep(call.command);
  return step === null ? null : outcomeOf(step, call.output);
}
