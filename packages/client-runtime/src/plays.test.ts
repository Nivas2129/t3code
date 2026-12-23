import { describe, expect, it } from "vite-plus/test";

import { nextPlaySlot, playTitleFrom, startPlay } from "./plays.ts";

describe("plays", () => {
  it("fills a pasted pull request in, and leaves the next part to the user", () => {
    const link = "https://github.com/acme/app/pull/12";
    const text = startPlay("Review {link} for {risk}", `see ${link}, please`);
    expect(text).toBe(`Review ${link} for {risk}`);
    expect(text.slice(nextPlaySlot(text)!.start, nextPlaySlot(text)!.end)).toBe("{risk}");
    expect(nextPlaySlot("{a} and {b}", 5)?.name).toBe("b");
    expect(nextPlaySlot("{a} and {b}", 11)?.name).toBe("a");
    expect(nextPlaySlot("const x = { y: 1 }")).toBeNull();
  });

  it("names a play after what it does", () => {
    expect(playTitleFrom("please review {link} and post it")).toBe("Review and post");
    expect(playTitleFrom("check the staging logs for errors")).toBe("Check the staging logs");
  });
});
