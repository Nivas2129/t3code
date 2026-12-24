import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { msg, useMessages } from "gt-react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { resolveProjectDefaultProviderModelSelection } from "~/providerInstances";
import { useChiefs } from "~/hooks/useChiefs";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useServerConfigs, waitForThreadShell } from "~/state/entities";
import { readEnvironmentProviders, usePrimaryEnvironmentId } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";

interface StaffTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId | undefined;
  /** Without a project: which chief, or else the one on screen. */
  readonly chiefId?: string | undefined;
  /** Skips the round trip when the thread is already listed. */
  readonly existing?: ThreadId | undefined;
}

/** The chief, or a project's lead, created the first time. Null after a failure it has reported. */
export function useEnsureStaffThread() {
  const m = useMessages();
  const serverConfigs = useServerConfigs();
  const { active } = useChiefs();
  const ensure = useOrchestrationCommand(projectEnvironment.ensureStaffThread, {
    reportFailure: false,
  });
  return async ({
    environmentId,
    projectId,
    chiefId: named,
    existing,
  }: StaffTarget): Promise<ThreadId | null> => {
    const chiefId = named ?? active?.id;
    if (existing !== undefined) return existing;
    const config = serverConfigs.get(environmentId);
    const modelSelection = config
      ? resolveProjectDefaultProviderModelSelection(
          readEnvironmentProviders(environmentId) ?? [],
          config.settings,
          projectId ?? null,
        )
      : null;
    const result = await ensure({
      environmentId,
      input: {
        ...(projectId !== undefined ? { projectId } : chiefId === undefined ? {} : { chiefId }),
        ...(modelSelection === null ? {} : { modelSelection }),
      },
    });
    if (result._tag === "Success") {
      // The reply arrives before the shell stream, and the route sends an unlisted thread home.
      await waitForThreadShell(scopeThreadRef(environmentId, result.value.threadId));
      return result.value.threadId;
    }
    if (!isAtomCommandInterrupted(result))
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title:
            projectId === undefined
              ? m(msg("Could not open the Chief of Staff"))
              : m(msg("Could not open the project's lead")),
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? m(msg("An error occurred.")),
        }),
      );
    return null;
  };
}

/**
 * Opens a new thread instead of a lead on a plain T3 Code server, which has none; `prompt` waits in
 * its composer. False when the project can have a lead.
 */
export function useOpenThreadWithoutLead() {
  const serverConfigs = useServerConfigs();
  const openDraft = useNewThreadHandler();
  return async ({ environmentId, projectId, existing }: StaffTarget, prompt?: string) => {
    const config = serverConfigs.get(environmentId);
    if (existing !== undefined || projectId === undefined || config === undefined) return false;
    if (config.environment.capabilities.staffThreads === true) return false;
    await openDraft(
      scopeProjectRef(environmentId, projectId),
      prompt === undefined ? undefined : { prompt },
    );
    return true;
  };
}

/** Opens the chief, or a project's lead, creating it the first time. */
export function useOpenStaffThread() {
  const navigate = useNavigate();
  const ensure = useEnsureStaffThread();
  const openWithoutLead = useOpenThreadWithoutLead();
  return async (target: StaffTarget) => {
    if (await openWithoutLead(target)) return;
    const threadId = await ensure(target);
    if (threadId === null) return;
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(target.environmentId, threadId)),
    });
  };
}

const PAGES_OF_A_CHIEF = ["/overview", "/inbox", "/live"];

/** Puts another chief on screen: in its chat, or on the page that is open if each has their own. */
export function useSwitchChief() {
  const environmentId = usePrimaryEnvironmentId();
  const pathname = useLocation({ select: (location) => location.pathname });
  const { show } = useChiefs();
  const openStaff = useOpenStaffThread();
  return (chiefId: string) => {
    show(chiefId);
    if (environmentId !== null && !PAGES_OF_A_CHIEF.some((page) => pathname.startsWith(page)))
      void openStaff({ environmentId, chiefId });
  };
}
