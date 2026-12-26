import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";

/**
 * Where work of `instanceId` goes on when that account reached its limit: the backup the user
 * chose for it, or, when it is somebody's backup itself, back to the account it stood in for.
 */
export function backupAccountFor(
  instanceId: ProviderInstanceId,
  backups: Readonly<Record<string, ProviderInstanceId>>,
  usable: (candidate: ProviderInstanceId) => boolean,
): ProviderInstanceId | null {
  const chosen = backups[instanceId];
  const stoodInFor = (Object.keys(backups) as Array<ProviderInstanceId>).filter(
    (from) => backups[from] === instanceId,
  );
  return (
    [...(chosen === undefined ? [] : [chosen]), ...stoodInFor].find(
      (candidate) => candidate !== instanceId && usable(candidate),
    ) ?? null
  );
}
