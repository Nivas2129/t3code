import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { useClientSettings, usePrimarySettings } from "~/hooks/useSettings";
import { useProjects, useQuietThreadShellSelector } from "~/state/entities";

import { assignCrew, CHIEF_CREW, type CrewMember } from "./crew";

/** The character who speaks for a thread: the chief, or whoever leads its project. */
export function useThreadCrew(ref: ScopedThreadRef | null): CrewMember | undefined {
  const enabled = useClientSettings((settings) => settings.chiefOfStaffEnabled);
  const chief = useQuietThreadShellSelector(ref, (shell) => shell?.source.staffRole === "chief");
  const projectId = useQuietThreadShellSelector(ref, (shell) => shell?.projectId ?? null);
  const projects = useProjects();
  const picks = usePrimarySettings((settings) => settings.projectCrew);
  if (!enabled || projectId === null) return undefined;
  return chief ? CHIEF_CREW : assignCrew(projects, picks).get(projectId);
}
