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
