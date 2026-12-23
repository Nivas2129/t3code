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

const CAST = [
  { id: "lelouch", name: "Lelouch" },
  { id: "luffy", name: "Luffy" },
  { id: "zoro", name: "Zoro" },
  { id: "nami", name: "Nami" },
  { id: "eren", name: "Eren" },
  { id: "levi", name: "Levi" },
  { id: "l", name: "L" },
  { id: "naruto", name: "Naruto" },
  { id: "goku", name: "Goku" },
] as const;

export interface CrewMember {
  readonly id: string;
  readonly name: string;
  readonly sheet: string;
}

/** The characters whose sheets are in `assets/crew`; adding or removing a file changes the cast. */
const CREW: ReadonlyArray<CrewMember> = CAST.flatMap(({ id, name }) => {
  const sheet = sheetOf(id);
  return sheet === undefined ? [] : [{ id, name, sheet }];
});

/** The first of the cast plans for everyone, so it plays the chief. */
export const CHIEF_CREW = CREW[0];
export const LEAD_CREW = CREW.slice(1);

/**
 * Who leads each project: the user's pick, or the cast in turn from the oldest project on, so the
 * same project keeps its character and neighbours differ.
 */
export function assignCrew(
  projects: ReadonlyArray<EnvironmentProject>,
  picks: Readonly<Record<string, string>>,
): ReadonlyMap<string, CrewMember> {
  const members = new Map<string, CrewMember>();
  if (LEAD_CREW.length === 0) return members;
  const oldestFirst = projects
    .filter((project) => !project.isScratch)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  for (const [index, project] of oldestFirst.entries())
    members.set(
      project.id,
      LEAD_CREW.find((member) => member.id === picks[project.id]) ??
        LEAD_CREW[index % LEAD_CREW.length]!,
    );
  return members;
}
