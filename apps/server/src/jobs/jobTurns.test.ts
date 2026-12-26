import { CALM_HOST_PRESSURE, type HostPressure } from "@t3tools/contracts/resourceTelemetry";
import { describe, expect, it } from "vite-plus/test";

import { automaticSlots, waitReason } from "./jobTurns.ts";

const GiB = 1024 ** 3;

const reason = (
  input: Partial<Omit<Parameters<typeof waitReason>[0], "pressure">> & {
    readonly pressure?: Partial<HostPressure>;
  },
) =>
  waitReason({
    held: false,
    running: 0,
    slots: 2,
    sinceStartMs: 60_000,
    waitedMs: 0,
    ...input,
    pressure: { ...CALM_HOST_PRESSURE, ...input.pressure },
  });

describe("waitReason", () => {
  it("fills the slots while the computer has room", () => {
    expect(reason({})).toBeNull();
    expect(reason({ running: 1 })).toBeNull();
    expect(reason({ running: 2 })).toBe("turn");
    expect(reason({ held: true })).toBe("held");
  });

  it("lets a lone job run where a second one would be too much", () => {
    const tight = { memory: "elevated", cpu: "elevated", diskFreeBytes: 8 * GiB } as const;
    expect(reason({ pressure: tight })).toBeNull();
    expect(reason({ running: 1, pressure: tight })).toBe("disk");
    expect(reason({ running: 1, pressure: { memory: "elevated" } })).toBe("memory");
    expect(reason({ running: 1, pressure: { cpu: "elevated" } })).toBe("busy");
  });

  it("starts nothing on a full disk or without memory", () => {
    expect(reason({ pressure: { disk: "severe" } })).toBe("disk");
    expect(reason({ pressure: { memory: "severe" } })).toBe("memory");
  });

  it("does not wait for good on work outside the line", () => {
    const pressure = { cpu: "severe" } as const;
    expect(reason({ pressure })).toBe("busy");
    expect(reason({ pressure, waitedMs: 6 * 60_000 })).toBeNull();
    expect(reason({ pressure: { memory: "severe" }, waitedMs: 6 * 60_000 })).toBeNull();
  });

  it("waits to see what the latest job takes", () => {
    expect(reason({ running: 1, sinceStartMs: 1_000 })).toBe("busy");
  });
});

it("gives a small computer one slot and no computer more than four", () => {
  expect(automaticSlots({ cores: 4, memoryBytes: 8 * GiB })).toBe(1);
  expect(automaticSlots({ cores: 12, memoryBytes: 16 * GiB })).toBe(2);
  expect(automaticSlots({ cores: 64, memoryBytes: 256 * GiB })).toBe(4);
});
