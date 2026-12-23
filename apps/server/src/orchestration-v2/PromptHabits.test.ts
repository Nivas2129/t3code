import { describe, expect, it } from "vite-plus/test";

import { minePromptHabits } from "./PromptHabits.ts";

const inThreads = (texts: ReadonlyArray<string>) =>
  texts.map((text, index) => ({ threadId: `thread-${index}`, text }));

describe("minePromptHabits", () => {
  it("joins wordings and links, and tells a request from a follow-up", () => {
    const habits = minePromptHabits([
      ...inThreads([
        "please review https://example.com/pull/1",
        "review https://example.com/pull/2 please",
        "please review https://example.com/pull/3",
      ]),
      ...inThreads(["commit it", "Commit it", "ok commit it"]),
    ]);
    expect(habits).toEqual([
      { text: "please review {link}", count: 3, threads: 3, kind: "play" },
      { text: "commit it", count: 3, threads: 3, kind: "reply" },
    ]);
  });

  it("leaves out nudges, slash commands, secrets and what one thread repeats", () => {
    const secret = "use a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6";
    expect(
      minePromptHabits([
        ...inThreads(["progress?", "Progress", "progress?"]),
        ...inThreads(["/compact", "/compact", "/compact"]),
        ...inThreads([secret, secret, secret]),
        ...Array.from({ length: 5 }, () => ({ threadId: "one", text: "rerun the app" })),
      ]),
    ).toEqual([]);
  });
});
