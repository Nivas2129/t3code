import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useGT } from "gt-react";

import { usePrimarySettings, useUpdatePrimarySettings } from "~/hooks/useSettings";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import {
  brandProviderInstanceEntries,
  deriveProviderInstanceEntries,
  isProviderInstancePickerReady,
} from "~/providerInstances";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { primaryServerProvidersAtom } from "~/state/server";

import type { ReplyChip } from "./ReplyChips";

const ACCOUNT_LIMIT = 2;

/** The user's other accounts for a thread that used up its own, as one-tap answers. */
export function useAccountSwitch(thread: EnvironmentThreadShell) {
  const gt = useGT();
  const primary = usePrimaryEnvironmentId();
  const providers = useAtomValue(primaryServerProvidersAtom);
  const providerInstances = usePrimarySettings((settings) => settings.providerInstances);
  const backups = usePrimarySettings((settings) => settings.backupAccounts);
  const update = useUpdatePrimarySettings();
  const send = useSendThreadMessage();
  const { modelSelection } = thread;
  const usedUp =
    thread.runtime?.lastErrorClass === "usage_limit" && thread.environmentId === primary;
  const accounts = usedUp
    ? brandProviderInstanceEntries(deriveProviderInstanceEntries(providers), { providerInstances })
    : [];
  const own = accounts.find(({ instanceId }) => instanceId === modelSelection.instanceId);
  const chips = accounts
    .filter(
      (account) =>
        account !== own &&
        account.driverKind === own?.driverKind &&
        isProviderInstancePickerReady(account),
    )
    .slice(0, ACCOUNT_LIMIT)
    .flatMap(({ instanceId, displayName }): ReadonlyArray<ReplyChip> => [
      {
        text: `always:${instanceId}`,
        label: gt`Always switch to ${{ account: displayName }}`,
        hint: gt`Goes on there now, and by itself whenever this account runs out`,
        recommended: true,
      },
      {
        text: `once:${instanceId}`,
        label: gt`Switch to ${{ account: displayName }} once`,
      },
    ]);
  /** Goes on with the account of a chip. Undefined when `text` is not one of them. */
  const choose = (text: string): Promise<boolean> | undefined => {
    if (!chips.some((chip) => chip.text === text)) return undefined;
    const instanceId = ProviderInstanceId.make(text.slice(text.indexOf(":") + 1));
    const runId = thread.latestRun?.runId;
    const going = send(scopeThreadRef(thread.environmentId, thread.id), "", {
      modelSelection: { ...modelSelection, instanceId },
      ...(runId === undefined ? {} : { manualContinuationOfRunId: runId }),
    });
    if (text.startsWith("always:"))
      update({ backupAccounts: { ...backups, [modelSelection.instanceId]: instanceId } });
    return going;
  };
  return { chips, choose };
}
