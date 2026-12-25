import type { LearnGrade, LearnIdea, LearnMemory, LearnRecall } from "@t3tools/contracts/learn";
import * as DateTime from "effect/DateTime";

const DAY_MS = 86_400_000;
const MAX_DAYS = 365;
/** A slip asks again the next day; sooner, the answer is still in the ear. */
const MIN_DAYS = 1;
const FIRST_DAYS = { again: 1, hard: 1, good: 3, easy: 7 } satisfies Record<LearnGrade, number>;
const GROWTH = { hard: 0.25, good: 1.4, easy: 2.4 } satisfies Record<
  Exclude<LearnGrade, "again">,
  number
>;
/** From here on an idea counts as learned rather than fresh. */
const SOLID_DAYS = 14;

/**
 * What a recall leaves behind. It only makes a memory last longer when time had passed since the
 * one before, so going over something five times in an evening counts once.
 */
export function remember(memory: LearnMemory | null, grade: LearnGrade, now: number): LearnMemory {
  const next = (wanted: number, lapses: number): LearnMemory => {
    const days = Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.round(wanted * 10) / 10));
    const iso = (at: number) => DateTime.formatIso(DateTime.makeUnsafe(at));
    return { days, lastAt: iso(now), dueAt: iso(now + days * DAY_MS), lapses };
  };
  if (memory === null) return next(FIRST_DAYS[grade], 0);
  if (grade === "again") return next(memory.days * 0.3, memory.lapses + 1);
  const waited = Math.min(1.5, (now - Date.parse(memory.lastAt)) / DAY_MS / memory.days);
  return next(memory.days * (1 + GROWTH[grade] * Math.max(0, waited)), memory.lapses);
}

/** How likely the learner still has it, from 0 to 1. */
export const strength = (memory: LearnMemory | null, now: number): number =>
  memory === null
    ? 0
    : 0.9 ** (Math.max(0, now - Date.parse(memory.lastAt)) / DAY_MS / memory.days);

export type LearnStanding = "new" | "fading" | "fresh" | "solid";

export function standing({ memory }: Pick<LearnIdea, "memory">, now: number): LearnStanding {
  if (memory === null) return "new";
  if (Date.parse(memory.dueAt) <= now) return "fading";
  return memory.days >= SOLID_DAYS ? "solid" : "fresh";
}

/**
 * What to ask now, the most faded first but never two of a subject in a row while another has
 * some: telling ideas apart is half of knowing them.
 */
export function dueRecalls(
  subjects: ReadonlyArray<{
    readonly threadId: string;
    readonly ideas: ReadonlyArray<LearnIdea>;
  }>,
  recalls: ReadonlyArray<LearnRecall>,
  now: number,
): ReadonlyArray<LearnRecall> {
  const piles = subjects.flatMap(({ threadId, ideas }) => {
    const pile = ideas
      .filter((idea) => standing(idea, now) === "fading")
      .sort((left, right) => strength(left.memory, now) - strength(right.memory, now))
      .flatMap(
        ({ id }) =>
          recalls.find((recall) => recall.threadId === threadId && recall.ideaId === id) ?? [],
      );
    return pile.length === 0 ? [] : [pile];
  });
  return Array.from({ length: Math.max(0, ...piles.map(({ length }) => length)) }, (_, turn) =>
    piles.flatMap((pile) => pile[turn] ?? []),
  ).flat();
}

export interface PlacedIdea {
  readonly idea: LearnIdea;
  /** How many ideas have to come before it. */
  readonly depth: number;
}

/** Ideas in an order that never puts one before what it builds on. Loops are cut. */
export function ideaOrder(ideas: ReadonlyArray<LearnIdea>): ReadonlyArray<PlacedIdea> {
  const byId = new Map(ideas.map((idea) => [idea.id, idea]));
  const depths = new Map<string, number>();
  const depthOf = (id: string, path: ReadonlySet<string>): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    const below = (byId.get(id)?.after ?? []).filter(
      (other) => byId.has(other) && !path.has(other),
    );
    const depth = Math.max(
      0,
      ...below.map((other) => depthOf(other, new Set(path).add(other)) + 1),
    );
    depths.set(id, depth);
    return depth;
  };
  return ideas
    .map((idea) => ({ idea, depth: depthOf(idea.id, new Set([idea.id])) }))
    .sort((left, right) => left.depth - right.depth);
}
