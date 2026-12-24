import { expect, it } from "@effect/vitest";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { Chief } from "@t3tools/contracts/settings";

import { assignmentRoute } from "./assignmentRoute.ts";

const workModel = { instanceId: ProviderInstanceId.make("codex"), model: "work-model" };
const chief = (id: string, projectIds: ReadonlyArray<string>, model: typeof workModel | null) =>
  ({ id, name: id, projectIds, modelSelection: model }) as unknown as Chief;
const all = [chief("Personal", [], null), chief("Work", ["shop"], workModel)];
const assign = (projectId: string, unseen = false, own = all[0]) =>
  assignmentRoute({
    all,
    own,
    projectId: ProjectId.make(projectId),
    callerId: ThreadId.make("personal-chat"),
    message: "Test the checkout",
    unseen,
  });

it("gives a chief's own projects to their leads, which report back", () => {
  for (const route of [assign("home"), assign("shop", false, all[1])]) {
    expect(route.chiefId).toBeUndefined();
    expect(route.message).toMatch(/report the outcome .* threadId personal-chat/);
  }
});

it("gives another chief's project to that chief, and says where an answer goes", () => {
  const route = assign("shop");
  expect(route.chiefId).toBe("Work");
  expect(route.message).toMatch(/^Test the checkout\n\n\(From Personal,.*threadId personal-chat/s);
});

it("keeps what the user has not seen away from the other chief, on that one's account", () => {
  const route = assign("shop", true);
  expect(route.chiefId).toBeUndefined();
  expect(route.modelSelection).toEqual(workModel);
});
