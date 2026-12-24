import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { useChiefCrew, useCrew } from "~/hooks/useChiefs";
import { useClientSettings } from "~/hooks/useSettings";
import { useQuietThreadShellSelector } from "~/state/entities";

import type { CrewMember } from "./crew";

/** The character who speaks for a thread: the chief, or whoever leads its project. */
export function useThreadCrew(ref: ScopedThreadRef | null): CrewMember | undefined {
  const enabled = useClientSettings((settings) => settings.chiefOfStaffEnabled);
  const chief = useQuietThreadShellSelector(ref, (shell) => shell?.source.staffRole === "chief");
  const projectId = useQuietThreadShellSelector(ref, (shell) => shell?.projectId ?? null);
  const crew = useCrew();
  const chiefCrew = useChiefCrew();
  if (!enabled || projectId === null) return undefined;
  return chief ? chiefCrew : crew.get(projectId);
}
