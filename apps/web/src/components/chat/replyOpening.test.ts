import { expect, test } from "vite-plus/test";

import { replyLine, replyOpening } from "./replyOpening";

const long = "More about it. ".repeat(40).trim();

test("opens a long reply with its first whole paragraphs", () => {
  expect(replyOpening(`All good.\n\n${long}\n\n${long}`)).toBe("All good.");
  expect(replyOpening(`## Result\n\nAll good.\n\n${long}`)).toBe("## Result\n\nAll good.");
  const table = "| a | b |\n|---|---|\n| 1 | 2 |";
  expect(replyOpening(`All good:\n\n${table}\n\n${long}`)).toBe(`All good:\n\n${table}`);
});

test("leaves a reply whole when little would be hidden", () => {
  expect(replyOpening("All good.")).toBeNull();
  expect(replyOpening(long)).toBeNull();
  expect(replyOpening(`${long}\n\nThat is all.`)).toBeNull();
  // One block of code, blank lines and all.
  expect(replyOpening(`\`\`\`\na\n\n${long}\n\n${long}\n\`\`\``)).toBeNull();
});

test("says a reply in one line", () => {
  expect(replyLine("\n## \n\n**All** good, see [the page](https://a.b/c).\n\nMore.")).toBe(
    "All good, see the page.",
  );
  expect(replyLine("```\ncode\n```")).not.toContain("```");
});
