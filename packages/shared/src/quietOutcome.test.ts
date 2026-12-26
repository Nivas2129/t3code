import { describe, expect, it } from "vite-plus/test";

import { quietOutcome } from "./quietOutcome.ts";

const outcome = (command: string, output = "Exit code 1", exitCode = 1) =>
  quietOutcome({ command, output, exitCode });

describe("quietOutcome", () => {
  it.each([
    ["grep -rn 'a && b' src", "nothing"],
    ["cd /repo && rg needle src | head -5; rg other src", "nothing"],
    ["cd /repo && grep x a.txt && grep y b.txt", "nothing"],
    ["LC_ALL=C /usr/bin/grep x a.txt", "nothing"],
    ["git -C /repo grep needle", "nothing"],
    ["git diff --quiet", "no"],
    ["test -f dist/index.js", "no"],
    ["which timeout", "nothing"],
  ])("reads %s as %s", (command, expected) => {
    expect(outcome(command)).toBe(expected);
  });

  it("tells a missing file from other trouble", () => {
    expect(outcome("ls dist", "Exit code 1\nls: dist: No such file or directory")).toBe("nothing");
    expect(outcome("ls dist", "Exit code 1\nls: dist: Permission denied")).toBeNull();
  });

  it.each([
    "vp test && grep passed out.txt",
    "vp test",
    "set -e\nvp test\ngrep x a.txt",
    "(vp test); grep x a.txt",
    "for f in *; do grep x $f; done",
    "grep x a.txt | xargs rm",
  ])("leaves %s a failure", (command) => {
    expect(outcome(command)).toBeNull();
  });

  it("leaves a search that broke a failure", () => {
    expect(outcome("grep -E '(' a.txt", "Exit code 2", 2)).toBeNull();
  });

  it("knows a rule of the user", () => {
    const output = "PreToolUse:Bash hook error: Blocked by the user's rule: no pkill";
    expect(quietOutcome({ command: "pkill node", output })).toBe("blocked");
    expect(quietOutcome({ output: `Error: ${output}` })).toBe("blocked");
  });
});
