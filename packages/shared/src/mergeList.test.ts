import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { MergeNote } from "@t3tools/contracts/chiefCard";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { expect, it } from "vite-plus/test";

import {
  mergeBacklogWords,
  type MergeThread,
  pullRequestPage,
  resolveMergeList,
  resolveMergeSteps,
} from "./mergeList.ts";

const NOW = Date.parse("2026-04-10T12:00:00.000Z");
const shop = ProjectId.make("shop");
const url = (number: number) => `https://github.com/acme/shop/pull/${number}`;

const link = (
  number: number,
  snapshot: Partial<NonNullable<ThreadPullRequestLink["snapshot"]>> = {},
  over: Partial<ThreadPullRequestLink> = {},
): ThreadPullRequestLink => ({
  host: "github.com",
  repository: "acme/shop",
  number,
  url: url(number),
  source: "created",
  linkedAt: `2026-04-10T10:00:0${number % 10}.000Z`,
  stack: null,
  ...over,
  snapshot: {
    state: "open",
    title: `Change ${number}`,
    headBranch: `change-${number}`,
    baseBranch: "main",
    isDraft: false,
    updatedAt: "2026-04-10T11:00:00.000Z",
    syncedAt: "2026-04-10T11:00:00.000Z",
    ...snapshot,
  },
});
const thread = (
  id: string,
  ...pullRequests: ReadonlyArray<ThreadPullRequestLink>
): MergeThread => ({
  id: ThreadId.make(id),
  projectId: shop,
  pullRequests,
  working: false,
});
const note = (number: number, over: Partial<MergeNote> = {}): MergeNote => ({
  url: url(number),
  gain: "Pages open faster",
  risk: "low",
  after: [],
  waitsFor: null,
  ...over,
});
const list = (threads: ReadonlyArray<MergeThread>, notes: ReadonlyArray<MergeNote> = []) =>
  resolveMergeList(threads, notes, NOW).map(({ link: { number }, hold }) => [
    number,
    hold === null ? "ready" : hold.kind === "after" ? hold.numbers.join() : hold.kind,
  ]);

it("puts the safest first and says why the others wait", () => {
  expect(
    list(
      [
        thread(
          "a",
          link(1),
          link(2),
          link(3, { checksState: "failing" }),
          link(4),
          link(5, { baseBranch: "change-1" }),
          link(6),
          link(7, { isDraft: true }),
          link(8, { mergeability: "conflicting" }),
          link(9),
          link(10, { updatedAt: "2026-04-01T11:00:00.000Z" }),
          link(11, { state: "merged" }),
          link(12, {}, { reviewTarget: true }),
          link(13, {}, { source: "stack-dismissed" }),
        ),
        { ...thread("b", link(14)), working: true },
      ],
      [
        note(1, { risk: "high" }),
        note(2),
        note(3),
        // One that is merged already holds nothing up.
        note(4, { risk: "medium", after: [url(11)] }),
        note(6, { after: [`${url(2)}/files`] }),
        note(9, { waitsFor: "A test on a phone" }),
      ],
    ),
  ).toEqual([
    [2, "ready"],
    [3, "ready"],
    [4, "ready"],
    [1, "ready"],
    [6, "2"],
    [5, "1"],
    [9, "said"],
    [14, "working"],
    [7, "draft"],
    [8, "conflict"],
    [10, "old"],
  ]);
});

it("puts the smaller change first when nobody said how risky they are", () => {
  expect(
    list([thread("a", link(1, { additions: 900, deletions: 40 }), link(2, { additions: 12 }))]),
  ).toEqual([
    [2, "ready"],
    [1, "ready"],
  ]);
});

it("lists one that several threads know once, with the newest state", () => {
  const rows = resolveMergeList(
    [
      thread(
        "lead",
        link(
          1,
          { title: "Newer", syncedAt: "2026-04-10T11:30:00.000Z" },
          {
            source: "agent",
            url: `${url(1)}/files`,
          },
        ),
      ),
      thread("worker", link(1)),
    ],
    [],
    NOW,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ threadId: "worker", link: { snapshot: { title: "Newer" } } });
});

it("holds a lead back only when many wait in its project", () => {
  const many = Array.from({ length: 10 }, (_, index) => link(index + 1));
  expect(mergeBacklogWords([thread("a", ...many)], shop, NOW)).toContain("10 pull requests");
  expect(mergeBacklogWords([thread("a", ...many)], ProjectId.make("other"), NOW)).toBe("");
  expect(mergeBacklogWords([thread("a", ...many.slice(1))], shop, NOW)).toBe("");
});

it("names a pull request by its page", () => {
  for (const each of [url(1), `${url(1)}/files#diff`, "https://GitHub.com/Acme/shop/pull/1/?w=1"])
    expect(pullRequestPage(each)).toBe(url(1));
});

it("lists what a merge leaves to do only once it is merged", () => {
  const notes = [
    note(1, { afterMerge: "Restart the worker" }),
    note(2, { afterMerge: "Deploy" }),
    note(3, { afterMerge: null }),
  ];
  const threads = [
    thread("a", link(1, { state: "merged" }), link(2)),
    thread("b", link(1, { state: "merged" }), link(3, { state: "merged" })),
  ];
  expect(resolveMergeSteps(threads, notes).map(({ number, step }) => [number, step])).toEqual([
    [1, "Restart the worker"],
  ]);
});
