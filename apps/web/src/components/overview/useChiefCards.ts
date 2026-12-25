import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ChiefCard, MergeNote } from "@t3tools/contracts/chiefCard";
import type { HandOver } from "@t3tools/contracts/handOver";

import { create } from "zustand";

import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQueryData } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

const NO_CARDS: ReadonlyArray<ChiefCard> = [];
const NO_MERGE_NOTES: ReadonlyArray<MergeNote> = [];
const NO_HAND_OVERS: ReadonlyArray<HandOver> = [];

/** Its place in the stack, and that place with what is on it now. */
export const cardId = ({ threadId, task }: ChiefCard) => `${threadId}:${task}`;
export const cardKey = (card: ChiefCard) => `${cardId(card)}:${card.updatedAt}`;

function useChiefCardList() {
  const environmentId = usePrimaryEnvironmentId();
  return useEnvironmentQueryData(
    environmentId === null ? null : serverEnvironment.chiefCardsLive({ environmentId, input: {} }),
  );
}

/** Dealt with by the user here, whether or not the server has heard of it yet. */
const useGone = create<ReadonlySet<string>>(() => new Set());
/** Words that could not be sent, for the card that comes back with them. */
const unsent = new Map<string, string>();

/** Takes a card off the screen before anything is sent, so that it can't be answered twice. */
export function takeAway(card: ChiefCard) {
  unsent.delete(cardKey(card));
  useGone.setState((gone) => new Set(gone).add(cardKey(card)), true);
}

/** Brings it back, with the words that did not reach the chief. */
export function bringBack(card: ChiefCard, words?: string) {
  if (words !== undefined) unsent.set(cardKey(card), words);
  useGone.setState((gone) => new Set([...gone].filter((key) => key !== cardKey(card))), true);
}

export const unsentWords = (card: ChiefCard) => unsent.get(cardKey(card));

/** What every chief on this computer put in front of the user, the longest waiting first. */
export function useChiefCards(): ReadonlyArray<ChiefCard> {
  const cards = useChiefCardList()?.cards ?? NO_CARDS;
  const gone = useGone();
  return cards.filter((card) => !gone.has(cardKey(card)));
}

/** What the staff says about pull requests that wait to be merged. */
export const useMergeNotes = (): ReadonlyArray<MergeNote> =>
  useChiefCardList()?.mergeNotes ?? NO_MERGE_NOTES;

/** What the chiefs on this computer passed on in the last days. */
export const useHandOvers = (): ReadonlyArray<HandOver> =>
  useChiefCardList()?.handOvers ?? NO_HAND_OVERS;

/** Takes a card away for good. A card that changed under the user's hand stays. */
export function useClearChiefCard() {
  const clear = useAtomCommand(serverEnvironment.clearChiefCard, { label: "clear a card" });
  return async (
    environmentId: ScopedThreadRef["environmentId"],
    card: ChiefCard,
    /** Merged from the card: it stays, as news, until the change is live. */
    merged?: true,
  ) => {
    const { threadId, task, updatedAt } = card;
    const result = await clear({
      environmentId,
      input: { threadId, task, updatedAt, ...(merged ? { merged } : {}) },
    });
    return result._tag === "Success";
  };
}
