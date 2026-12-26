import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { MACHINE_JOB_SLOTS_MAX } from "@t3tools/contracts/machineJobs";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { T, useGT } from "gt-react";

import {
  brandProviderInstanceEntries,
  deriveProviderInstanceEntries,
  isProviderInstancePickerVisible,
} from "~/providerInstances";
import { serverEnvironment } from "~/state/server";

import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const NONE = "none";
const AUTOMATIC = "automatic";
const SLOTS = Array.from({ length: MACHINE_JOB_SLOTS_MAX }, (_, index) => index + 1);

/** For each account that has another one like it: where its work goes on once it runs out. */
export function BackupAccountRow() {
  const { environment } = useSettingsScope();
  return environment ? <BackupAccounts environmentId={environment.environmentId} /> : null;
}

function BackupAccounts({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const update = useUpdateScopedSettings();
  const accounts = brandProviderInstanceEntries(
    deriveProviderInstanceEntries(
      useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? [],
    ),
    settings,
  ).filter(isProviderInstancePickerVisible);
  const rows = accounts
    .map((account) => ({
      account,
      others: accounts.filter(
        (other) => other !== account && other.driverKind === account.driverKind,
      ),
    }))
    .filter(({ others }) => others.length > 0);
  if (rows.length === 0) return null;
  const { backupAccounts } = settings;
  const choose = (from: ProviderInstanceId, to: string) => {
    update({
      backupAccounts:
        to === NONE
          ? Object.fromEntries(
              Object.entries(backupAccounts).filter(([account]) => account !== from),
            )
          : { ...backupAccounts, [from]: ProviderInstanceId.make(to) },
    });
  };
  return (
    <SettingsRow
      serverScoped
      {...setting("backup-accounts")}
      description={gt`When an account runs out, its threads go on with the one you pick here, and come back when that one runs out too.`}
      settingKeys={["backupAccounts"]}
    >
      <ul className="mt-3 flex flex-col gap-2 pb-3">
        {rows.map(({ account, others }) => {
          const chosen = backupAccounts[account.instanceId];
          return (
            <li key={account.instanceId} className="flex min-w-0 items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 truncate">{account.displayName}</span>
              <Select
                value={chosen ?? NONE}
                onValueChange={(value) => {
                  if (value !== null) choose(account.instanceId, value);
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-48 shrink-0"
                  aria-label={gt`Backup for ${{ account: account.displayName }}`}
                >
                  <SelectValue>
                    {others.find(({ instanceId }) => instanceId === chosen)?.displayName ??
                      gt`Wait for the reset`}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem hideIndicator value={NONE}>
                    <T>Wait for the reset</T>
                  </SelectItem>
                  {others.map(({ instanceId, displayName }) => (
                    <SelectItem hideIndicator key={instanceId} value={instanceId}>
                      {displayName}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </li>
          );
        })}
      </ul>
    </SettingsRow>
  );
}

/** Whether agents wait for each other with heavy commands, and how many of those run at once. */
export function MachineJobRows() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const update = useUpdateScopedSettings();
  const { machineJobSlots } = settings;
  return (
    <>
      <SettingsRow
        serverScoped
        {...setting("machine-jobs")}
        description={gt`Agents of every project run heavy commands one after another, when the computer has room. The line is on the Live page.`}
        settingKeys={["machineJobs"]}
        control={
          <ScopedSwitch
            settingKeys={["machineJobs"]}
            checked={settings.machineJobs}
            onCheckedChange={(checked) => update({ machineJobs: Boolean(checked) })}
            aria-label={gt`Builds and tests take turns`}
          />
        }
      />
      {settings.machineJobs ? (
        <SettingsRow
          serverScoped
          {...setting("machine-job-slots")}
          description={gt`How many may run together. Automatic goes by this computer's processor and memory.`}
          settingKeys={["machineJobSlots"]}
          control={
            <Select
              value={machineJobSlots === null ? AUTOMATIC : String(machineJobSlots)}
              onValueChange={(value) => {
                if (value !== null)
                  update({ machineJobSlots: value === AUTOMATIC ? null : Number(value) });
              }}
            >
              <SelectTrigger
                size="sm"
                className="w-full sm:w-40"
                aria-label={gt`Builds and tests at the same time`}
              >
                <SelectValue>
                  {machineJobSlots === null ? gt`Automatic` : String(machineJobSlots)}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value={AUTOMATIC}>
                  <T>Automatic</T>
                </SelectItem>
                {SLOTS.map((count) => (
                  <SelectItem hideIndicator key={count} value={String(count)}>
                    {count}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      ) : null}
    </>
  );
}
