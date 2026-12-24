import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type Chief, chiefOfProject, chiefOfThread } from "@t3tools/contracts/settings";
import { expect, it } from "vite-plus/test";

import { chiefsToSave, projectFolders } from "./chiefsDraft";

const project = (id: string, workspaceRoot: string) => ({
  id: ProjectId.make(id),
  title: id,
  workspaceRoot,
});
const chief = (id: string): Chief => ({
  id,
  name: ` ${id} `,
  crew: null,
  threadId: ThreadId.make(`${id}-chat`),
  projectIds: [],
  modelSelection: null,
});

it("lists a folder that is a project with the projects inside it", () => {
  const folders = projectFolders([
    project("shop", "/dev/shop"),
    project("api", "/dev/shop/api"),
    project("web", "/dev/shop/web/"),
    project("game", "/dev/game"),
  ]);
  expect(folders.map(({ name, projects }) => [name, projects.map(({ id }) => id)])).toEqual([
    ["dev", ["game"]],
    ["shop", ["api", "shop", "web"]],
  ]);
});

it("gives each chief its projects and the first one everything else", () => {
  const owners = new Map([
    [ProjectId.make("api"), "work"],
    [ProjectId.make("game"), "personal"],
  ]);
  const saved = chiefsToSave([chief("personal"), chief("work")], owners);
  expect(saved.map(({ name }) => name)).toEqual(["personal", "work"]);
  expect(chiefOfProject(saved, "api")?.id).toBe("work");
  expect(chiefOfProject(saved, "game")?.id).toBe("personal");
  expect(chiefOfProject(saved, "added-later")?.id).toBe("personal");
  // Work a chief does outside any project stays with it.
  const scratch = { id: "t", projectId: "scratch", launchedFrom: { threadId: "work-chat" } };
  expect(chiefOfThread(saved, scratch)?.id).toBe("work");
  expect(chiefsToSave([chief("personal")], owners)).toEqual([]);
});
