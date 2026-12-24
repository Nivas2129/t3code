import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { type Chief, chiefOfProject, chiefOfThread } from "@t3tools/contracts/settings";
import { useParams } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useEffect } from "react";
import { create } from "zustand";

import { assignCrew, crewById, type CrewMember } from "~/components/overview/crew";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import {
  useClientSettings,
  usePrimarySettings,
  useUpdatePrimarySettings,
} from "~/hooks/useSettings";
import { useProjects, useQuietThreadShells, useQuietThreadShellSelector } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { resolveThreadRouteRef } from "~/threadRoutes";

/** Whether the dialog to add, split and remove chiefs is open. */
export const useChiefsDialog = create<{ readonly open: boolean }>(() => ({ open: false }));
export const openChiefs = () => useChiefsDialog.setState({ open: true });

const NO_CHIEFS: ReadonlyArray<Chief> = [];
const useLastChief = () => useLocalStorage("t3code:chief", "", Schema.String);

export const chiefOfShell = (chiefs: ReadonlyArray<Chief>, thread: EnvironmentThreadShell) =>
  chiefOfThread(chiefs, { ...thread, launchedFrom: thread.source.launchedFrom });

/**
 * Every chief and the one on screen: whose thread is open, or else whose was last. `active` is
 * undefined while there is only the unnamed one, which has everything, or Chief of Staff is off.
 */
export function useChiefs() {
  const enabled = useClientSettings((settings) => settings.chiefOfStaffEnabled);
  const saved = usePrimarySettings((settings) => settings.chiefs);
  const chiefs = enabled ? saved : NO_CHIEFS;
  const [last, setLast] = useLastChief();
  const routeRef = resolveThreadRouteRef(useParams({ strict: false }));
  const opened = useQuietThreadShellSelector(routeRef, (shell) =>
    shell === null ? undefined : chiefOfShell(chiefs, shell)?.id,
  );
  const active =
    chiefs.find(({ id }) => id === opened) ?? chiefs.find(({ id }) => id === last) ?? chiefs[0];
  return { chiefs, active, opened, show: setLast };
}

/** Pages without a thread, such as the Overview, stay with the chief whose thread was open. */
export function useRememberChief() {
  const { opened, show } = useChiefs();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- threads open from links, history and the palette, and the choice is kept in local storage
  useEffect(() => {
    if (opened !== undefined) show(opened);
  }, [opened, show]);
}

export function useChiefProjects() {
  const projects = useProjects();
  const { chiefs, active } = useChiefs();
  return active === undefined
    ? projects
    : projects.filter(({ id }) => chiefOfProject(chiefs, id) === active);
}

export function useChiefThreads() {
  const threads = useQuietThreadShells();
  const { chiefs, active } = useChiefs();
  return active === undefined
    ? threads
    : threads.filter((thread) => chiefOfShell(chiefs, thread) === active);
}

/** Who leads each project, over all chiefs, so nobody leads two. */
export function useCrew(): ReadonlyMap<string, CrewMember> {
  const projects = useProjects();
  const picks = usePrimarySettings((settings) => settings.projectCrew);
  const chiefs = usePrimarySettings((settings) => settings.chiefs);
  return assignCrew(
    projects,
    picks,
    chiefs.map(({ crew }) => crew),
  );
}

/** The character of the chief on screen. */
export const useChiefCrew = () => crewById(useChiefs().active?.crew);

/** A project added while a chief is on screen is theirs. */
export function useKeepWithChief() {
  const { chiefs, active } = useChiefs();
  const update = useUpdatePrimarySettings();
  const primary = usePrimaryEnvironmentId();
  return (environmentId: EnvironmentId, projectId: ProjectId) => {
    if (environmentId !== primary || active === undefined || active === chiefs[0]) return;
    update({
      chiefs: chiefs.map((chief) =>
        chief === active ? { ...chief, projectIds: [...chief.projectIds, projectId] } : chief,
      ),
    });
  };
}
