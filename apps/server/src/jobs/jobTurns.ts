import type { MachineJobWait } from "@t3tools/contracts/machineJobs";
import type { HostPressure } from "@t3tools/contracts/resourceTelemetry";

const GiB = 1024 ** 3;
/** Room a second job needs on the disk; a lone one only needs the disk not to be full. */
const ROOMY_DISK_BYTES = 10 * GiB;
/** A job takes a while to show in the load, so the next one waits to see it. */
const SETTLE_MS = 10_000;
/** Work outside the line can keep a computer busy for good, and must not stop it for good. */
const PATIENCE_MS = 5 * 60_000;

/** Two on a laptop with 16 GB: a build alone rarely takes less than half of either. */
export const automaticSlots = (machine: { readonly cores: number; readonly memoryBytes: number }) =>
  Math.min(
    4,
    Math.max(
      1,
      Math.min(Math.floor(machine.memoryBytes / (8 * GiB)), Math.floor(machine.cores / 4)),
    ),
  );

/** Why the first in line cannot start, or null when it can. */
export function waitReason(input: {
  readonly held: boolean;
  readonly running: number;
  readonly slots: number;
  readonly pressure: HostPressure;
  /** Since the latest job started. */
  readonly sinceStartMs: number;
  readonly waitedMs: number;
}): MachineJobWait | null {
  const { pressure, running } = input;
  if (input.held) return "held";
  if (running >= input.slots) return "turn";
  if (
    pressure.disk === "severe" ||
    (running > 0 && pressure.diskFreeBytes !== null && pressure.diskFreeBytes < ROOMY_DISK_BYTES)
  )
    return "disk";
  if (running === 0) {
    if (input.waitedMs >= PATIENCE_MS) return null;
    if (pressure.memory === "severe") return "memory";
    return pressure.cpu === "severe" ? "busy" : null;
  }
  if (pressure.memory !== "none") return "memory";
  return pressure.cpu !== "none" || input.sinceStartMs < SETTLE_MS ? "busy" : null;
}
