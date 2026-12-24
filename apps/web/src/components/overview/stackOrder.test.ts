import { expect, test } from "vite-plus/test";

import { isFolded, stackOrder } from "./stackOrder";

const entry = (key: string, needsUser: boolean, since: string) => ({
  id: key,
  key,
  needsUser,
  since,
});
const news = entry("news", false, "1");
const young = entry("young", true, "3");
const old = entry("old", true, "2");
const keys = (later: ReadonlyArray<string>, front: string | null = null) =>
  stackOrder([news, young, old], { later, front }).map(({ key }) => key);

test("puts what needs the user first, the longest waiting on top", () => {
  expect(keys([])).toEqual(["old", "young", "news"]);
});

test("puts off to the back in turn, and picks to the front", () => {
  expect(keys(["old"])).toEqual(["young", "news", "old"]);
  expect(keys(["old", "young", "news"])).toEqual(["old", "young", "news"]);
  expect(keys(["old"], "news")).toEqual(["news", "young", "old"]);
});

test("comes back with something new", () => {
  expect(isFolded([news, old], new Set(["news", "old"]))).toBe(true);
  expect(isFolded([news, old, young], new Set(["news", "old"]))).toBe(false);
  expect(isFolded([], new Set())).toBe(false);
});
