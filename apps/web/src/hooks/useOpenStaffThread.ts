import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { msg, useMessages } from "gt-react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { resolveProjectDefaultProviderModelSelection } from "~/providerInstances";
import { useServerConfigs, waitForThreadShell } from "~/state/entities";
import { readEnvironmentProviders } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";

/** Opens the chief, or a project's lead, creating it the first time. */
export function useOpenStaffThread() {
  const m = useMessages();
  const navigate = useNavigate();
  const serverConfigs = useServerConfigs();
  const ensure = useOrchestrationCommand(projectEnvironment.ensureStaffThread, {
    reportFailure: false,
  });
  return async (target: {
    readonly environmentId: EnvironmentId;
    readonly projectId?: ProjectId | undefined;
    /** Skips the round trip when the thread is already listed. */
    readonly existing?: ThreadId | undefined;
  }) => {
    const { environmentId, projectId, existing } = target;
    const open = (threadId: ThreadId) =>
      navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
      });
    if (existing !== undefined) {
      await open(existing);
      return;
    }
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
        ...(projectId === undefined ? {} : { projectId }),
        ...(modelSelection === null ? {} : { modelSelection }),
      },
    });
    if (result._tag === "Success") {
      // The reply arrives before the shell stream, and the route sends an unlisted thread home.
      await waitForThreadShell(scopeThreadRef(environmentId, result.value.threadId));
      await open(result.value.threadId);
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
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
  };
}
