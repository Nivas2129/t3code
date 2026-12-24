import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { CrewState } from "@t3tools/client-runtime/state/crew-floor";

const sheets = import.meta.glob<string>("../../assets/crew/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});
const sheetOf = (id: string) => sheets[`../../assets/crew/${id}.webp`];

export type CrewPose = "idle" | CrewState;

/** A sheet's columns, in order. */
export const POSE_COLUMN = {
  idle: 0,
  working: 1,
  needs: 2,
  done: 3,
  asleep: 4,
} satisfies Record<CrewPose, number>;

/** `color` lights the bar for them; all of them carry dark text. */
const CAST = [
  { id: "lelouch", name: "Lelouch", color: "oklch(0.68 0.17 300)" },
  { id: "luffy", name: "Luffy", color: "oklch(0.67 0.2 27)" },
  { id: "zoro", name: "Zoro", color: "oklch(0.73 0.16 150)" },
  { id: "nami", name: "Nami", color: "oklch(0.79 0.15 75)" },
  { id: "eren", name: "Eren", color: "oklch(0.7 0.09 175)" },
  { id: "levi", name: "Levi", color: "oklch(0.72 0.07 235)" },
  { id: "l", name: "L", color: "oklch(0.74 0.02 260)" },
  { id: "naruto", name: "Naruto", color: "oklch(0.75 0.17 55)" },
  { id: "goku", name: "Goku", color: "oklch(0.7 0.16 255)" },
  { id: "gojo", name: "Gojo", color: "oklch(0.77 0.12 220)" },
  { id: "anya", name: "Anya", color: "oklch(0.78 0.13 355)" },
  { id: "saitama", name: "Saitama", color: "oklch(0.84 0.16 95)" },
  { id: "mikasa", name: "Mikasa", color: "oklch(0.66 0.17 20)" },
  { id: "vegeta", name: "Vegeta", color: "oklch(0.66 0.16 265)" },
  { id: "frieren", name: "Frieren", color: "oklch(0.85 0.05 90)" },
  { id: "tanjiro", name: "Tanjiro", color: "oklch(0.72 0.12 165)" },
  { id: "chopper", name: "Chopper", color: "oklch(0.74 0.15 0)" },
  { id: "kakashi", name: "Kakashi", color: "oklch(0.74 0.06 200)" },
  { id: "edward", name: "Edward", color: "oklch(0.8 0.15 85)" },
  { id: "deku", name: "Deku", color: "oklch(0.75 0.15 160)" },
  { id: "nezuko", name: "Nezuko", color: "oklch(0.76 0.13 345)" },
  { id: "killua", name: "Killua", color: "oklch(0.78 0.08 265)" },
  { id: "spike", name: "Spike", color: "oklch(0.68 0.12 250)" },
  { id: "sanji", name: "Sanji", color: "oklch(0.82 0.13 95)" },
  { id: "gintoki", name: "Gintoki", color: "oklch(0.8 0.06 235)" },
] as const;

export interface CrewMember {
  readonly id: string;
  readonly name: string;
  readonly sheet: string;
  readonly color: string;
}

/** The characters whose sheets are in `assets/crew`; adding or removing a file changes the cast. */
const CREW: ReadonlyArray<CrewMember> = CAST.flatMap(({ id, name, color }) => {
  const sheet = sheetOf(id);
  return sheet === undefined ? [] : [{ id, name, sheet, color }];
});

/** The first of the cast plans for everyone, so it plays the chief. */
const CHIEF_CREW = CREW[0];
export const LEAD_CREW = CREW.slice(1);
/** Everyone, for a person choosing how they look to others. */
export const EVERYONE = CREW;
/** By id, or the chief's for one this build does not have. */
export const crewById = (id: string | null | undefined) =>
  CREW.find((member) => member.id === id) ?? CHIEF_CREW;

type CrewProject = Pick<
  EnvironmentProject,
  "id" | "environmentId" | "isScratch" | "createdAt" | "workspaceRoot" | "repositoryIdentity"
>;

/** Whether two apps hold the same project: the same repository, or the same folder. */
export const isSameProject = (
  left: Omit<CrewProject, "isScratch" | "createdAt">,
  right: Omit<CrewProject, "isScratch" | "createdAt">,
) =>
  left.environmentId !== right.environmentId &&
  (left.repositoryIdentity != null && right.repositoryIdentity != null
    ? left.repositoryIdentity.canonicalKey === right.repositoryIdentity.canonicalKey
    : left.workspaceRoot === right.workspaceRoot);

/**
 * Who leads each project: the user's pick, or whoever is left, handed out from the oldest project
 * on. Nobody leads two projects until the cast runs out, but one that two apps hold keeps its face.
 */
export function assignCrew(
  projects: ReadonlyArray<CrewProject>,
  picks: Readonly<Record<string, string>>,
  /** Characters that play a chief. */
  chiefs: ReadonlyArray<string | null> = [],
): ReadonlyMap<string, CrewMember> {
  const members = new Map<string, CrewMember>();
  if (LEAD_CREW.length === 0) return members;
  const oldestFirst = projects
    .filter((project) => !project.isScratch)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  for (const project of oldestFirst) {
    const picked = LEAD_CREW.find((member) => member.id === picks[project.id]);
    if (picked !== undefined) members.set(project.id, picked);
  }
  const taken = new Set(members.values());
  const free = LEAD_CREW.filter((member) => !taken.has(member) && !chiefs.includes(member.id));
  let next = 0;
  for (const project of oldestFirst) {
    if (members.has(project.id)) continue;
    const twin = oldestFirst.find(
      (other) => members.has(other.id) && isSameProject(project, other),
    );
    members.set(
      project.id,
      (twin && members.get(twin.id)) ?? free[next] ?? LEAD_CREW[next % LEAD_CREW.length]!,
    );
    if (twin === undefined) next += 1;
  }
  return members;
}

/** The picks after `projectId` takes `memberId`. A project that had that character gets this one's. */
export function pickCrew(
  crew: ReadonlyMap<string, CrewMember>,
  picks: Readonly<Record<string, string>>,
  projectId: string,
  memberId: string,
): Record<string, string> {
  const previous = crew.get(projectId);
  const holder = [...crew].find(([, member]) => member.id === memberId)?.[0];
  return {
    ...picks,
    ...(holder !== undefined && previous !== undefined ? { [holder]: previous.id } : {}),
    [projectId]: memberId,
  };
}
