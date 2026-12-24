import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ChiefCard } from "@t3tools/contracts/chiefCard";
import type { HandOver } from "@t3tools/contracts/handOver";

import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQueryData } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

const NO_CARDS: ReadonlyArray<ChiefCard> = [];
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

/** What every chief on this computer put in front of the user, the longest waiting first. */
export const useChiefCards = (): ReadonlyArray<ChiefCard> => useChiefCardList()?.cards ?? NO_CARDS;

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
