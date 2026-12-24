import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";

import { useEnvironmentLabel, usePrimaryEnvironmentId } from "~/state/environments";

/** Names the machine a project is on when it is not this app's own; two apps can hold one project. */
export function useElsewhere(environmentId: EnvironmentId): string | null {
  const gt = useGT();
  const primary = usePrimaryEnvironmentId();
  const own = useEnvironmentLabel(primary);
  const label = useEnvironmentLabel(environmentId);
  if (environmentId === primary || label === null) return null;
  return label === own ? gt`another app on this machine` : label;
}
