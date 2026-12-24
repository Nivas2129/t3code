import { expect, it } from "vite-plus/test";

import { afterWorkWords, pullRequestBaseWords } from "./afterWork.ts";

it("gives a lead the go-ahead only as far as the user set it", () => {
  expect(afterWorkWords(undefined)).toBe("");
  expect(afterWorkWords({ review: false, upTo: "report" })).toBe("");
  const commit = afterWorkWords({ review: false, upTo: "commit" });
  expect(commit).toContain("commit it, then report");
  expect(commit).not.toMatch(/push its|open a pull request|review/);
  expect(afterWorkWords({ review: true, upTo: "report" })).not.toContain("commit it");
  expect(afterWorkWords({ review: true, upTo: "pull-request" })).toMatch(
    /review it.*commit it, then push its branch, then open a pull request, then report/,
  );
  const based = { review: false, upTo: "pull-request", base: "main" } as const;
  expect(afterWorkWords(based)).toContain("open a pull request into `main`, then report");
  expect(pullRequestBaseWords(based)).toContain("go into `main` unless");
  expect(pullRequestBaseWords({ review: true, upTo: "report" })).toBe("");
});
