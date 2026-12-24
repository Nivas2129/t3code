import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { assignCrew, LEAD_CREW, pickCrew } from "./crew";

const projects = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: ProjectId.make(`p${index}`),
    environmentId: EnvironmentId.make("here"),
    workspaceRoot: `/code/p${index}`,
    createdAt: `2026-01-01T00:00:${String(index).padStart(2, "0")}.000Z`,
  }));

describe("assignCrew", () => {
  it("repeats nobody until the cast runs out", () => {
    const everyone = LEAD_CREW.length;
    expect(new Set(assignCrew(projects(everyone), {}).values()).size).toBe(everyone);
    expect(assignCrew(projects(everyone + 1), {}).size).toBe(everyone + 1);
  });

  it("gives a project that another app holds too the same character", () => {
    const [first, second] = projects(2) as [
      ReturnType<typeof projects>[0],
      ReturnType<typeof projects>[0],
    ];
    const twin = {
      ...first,
      id: ProjectId.make("twin"),
      environmentId: EnvironmentId.make("there"),
    };
    const crew = assignCrew([twin, first, second], {});
    expect(crew.get("twin")).toBe(crew.get("p0"));
    expect(crew.get("p1")).not.toBe(crew.get("p0"));
    expect(assignCrew([twin, first], { p0: LEAD_CREW[5]!.id }).get("twin")).toBe(LEAD_CREW[5]);
  });

  it("swaps two projects when one takes the other's character, and moves nobody else", () => {
    const list = projects(LEAD_CREW.length);
    const before = assignCrew(list, {});
    const after = assignCrew(list, pickCrew(before, {}, "p1", before.get("p4")!.id));
    expect(after.get("p1")).toBe(before.get("p4"));
    expect(after.get("p4")).toBe(before.get("p1"));
    for (const { id } of list)
      if (id !== "p1" && id !== "p4") expect(after.get(id)).toBe(before.get(id));
  });
});
