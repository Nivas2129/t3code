import { create } from "zustand";

export interface StackEntry {
  /** One place in the stack, for as long as the matter is open. */
  readonly id: string;
  /** Changes when there is something new to see about it, which undoes what the user put off. */
  readonly key: string;
  readonly needsUser: boolean;
  /** Since when it waits. */
  readonly since: string;
}

interface PutOff {
  /** Sent to the back, in this order. */
  readonly later: ReadonlyArray<string>;
  /** Folded away until something else turns up. */
  readonly folded: ReadonlySet<string>;
  readonly front: string | null;
}

/** What the user did with the stack, until the app restarts. */
export const useCardStack = create<PutOff>(() => ({ later: [], folded: new Set(), front: null }));

export const sendToBack = ({ key }: Pick<StackEntry, "key">) =>
  useCardStack.setState(({ later, front }) => ({
    later: [...later.filter((other) => other !== key), key],
    front: front === key ? null : front,
  }));
export const bringToFront = ({ key }: Pick<StackEntry, "key">) =>
  useCardStack.setState(({ later }) => ({
    later: later.filter((other) => other !== key),
    front: key,
  }));
export const foldAway = (entries: ReadonlyArray<StackEntry>) =>
  useCardStack.setState({ folded: new Set(entries.map(({ key }) => key)) });
export const unfold = () => useCardStack.setState({ folded: new Set() });

/**
 * Most urgent first: what only the user can move on, then news, the longest waiting on top. What
 * they picked goes before that, and what they sent to the back after it.
 */
export function stackOrder<E extends StackEntry>(
  entries: ReadonlyArray<E>,
  { later, front }: Pick<PutOff, "later" | "front">,
): ReadonlyArray<E> {
  const rank = ({ key, needsUser }: StackEntry) =>
    key === front ? -1 : later.includes(key) ? 2 + later.indexOf(key) : needsUser ? 0 : 1;
  return entries.toSorted(
    (left, right) => rank(left) - rank(right) || left.since.localeCompare(right.since),
  );
}

/** Whether all of it is folded away; one more card brings the whole stack back. */
export const isFolded = (entries: ReadonlyArray<StackEntry>, folded: ReadonlySet<string>) =>
  entries.length > 0 && entries.every(({ key }) => folded.has(key));
