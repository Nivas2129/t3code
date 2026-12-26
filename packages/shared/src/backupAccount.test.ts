import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it } from "vite-plus/test";

import { backupAccountFor } from "./backupAccount.ts";

const work = ProviderInstanceId.make("work");
const home = ProviderInstanceId.make("home");

it("goes to the backup, and from there back once that one is used up too", () => {
  const backups = { [work]: home };
  expect(backupAccountFor(work, backups, () => true)).toBe(home);
  expect(backupAccountFor(home, backups, () => true)).toBe(work);
  expect(backupAccountFor(home, backups, (id) => id !== work)).toBeNull();
  expect(backupAccountFor(work, {}, () => true)).toBeNull();
});
