import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ChiefCard } from "@t3tools/contracts/chiefCard";

import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQueryData } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

const NO_CARDS: ReadonlyArray<ChiefCard> = [];

/** Its place in the stack, and that place with what is on it now. */
export const cardId = ({ threadId, task }: ChiefCard) => `${threadId}:${task}`;
export const cardKey = (card: ChiefCard) => `${cardId(card)}:${card.updatedAt}`;

/** What every chief on this computer put in front of the user, the longest waiting first. */
export function useChiefCards(): ReadonlyArray<ChiefCard> {
  const environmentId = usePrimaryEnvironmentId();
  return (
    useEnvironmentQueryData(
      environmentId === null
        ? null
        : serverEnvironment.chiefCardsLive({ environmentId, input: {} }),
    )?.cards ?? NO_CARDS
  );
}

/** Takes a card away for good. A card that changed under the user's hand stays. */
export function useClearChiefCard() {
  const clear = useAtomCommand(serverEnvironment.clearChiefCard, { label: "clear a card" });
  return async (environmentId: ScopedThreadRef["environmentId"], card: ChiefCard) => {
    const { threadId, task, updatedAt } = card;
    const result = await clear({ environmentId, input: { threadId, task, updatedAt } });
    return result._tag === "Success";
  };
}
