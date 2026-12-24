import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Chief } from "@t3tools/contracts/settings";

/** The chiefs to save. One alone needs no name of its own and has every project. */
export const chiefsToSave = (
  chiefs: ReadonlyArray<Chief>,
  owners: ReadonlyMap<ProjectId, string>,
): ReadonlyArray<Chief> =>
  chiefs.length < 2
    ? []
    : chiefs.map((chief, index) => ({
        ...chief,
        name: chief.name.trim(),
        // The first has whatever the others do not, new projects included.
        projectIds:
          index === 0 ? [] : [...owners].flatMap(([id, owner]) => (owner === chief.id ? [id] : [])),
      }));

type FolderProject = Pick<EnvironmentProject, "id" | "title" | "workspaceRoot">;

const parentOf = (path: string) => path.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "");

/** Projects by the folder they are in. One that itself holds others is listed with those. */
export function projectFolders<Project extends FolderProject>(projects: ReadonlyArray<Project>) {
  const parents = new Set(projects.map(({ workspaceRoot }) => parentOf(workspaceRoot)));
  const folderOf = ({ workspaceRoot }: Project) =>
    parents.has(workspaceRoot) ? workspaceRoot : parentOf(workspaceRoot);
  return [...new Set(projects.map(folderOf))]
    .map((path) => ({
      path,
      name: path.split(/[\\/]/).at(-1) || path,
      projects: projects
        .filter((project) => folderOf(project) === path)
        .toSorted((left, right) => left.title.localeCompare(right.title)),
    }))
    .sort((left, right) => left.path.localeCompare(right.path));
}
