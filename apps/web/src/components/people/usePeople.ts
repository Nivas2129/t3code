import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { Ally, AllyListResult, AllyMessage } from "@t3tools/contracts/ally";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT, useMessages } from "gt-react";
import { create } from "zustand";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQueryData } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

const NOBODY: AllyListResult = { self: null, relayUrl: null, allies: [] };

/** Whether "Add a person" is open. */
export const useAddPerson = create<{ readonly open: boolean }>(() => ({ open: false }));
export const openAddPerson = () => useAddPerson.setState({ open: true });

/** The people whose Chief of Staff can write to this one. */
export function usePeople(): AllyListResult {
  const environmentId = usePrimaryEnvironmentId();
  return (
    useEnvironmentQueryData(
      environmentId === null ? null : serverEnvironment.alliesLive({ environmentId, input: {} }),
    ) ?? NOBODY
  );
}

export type Person = Ally & { readonly name: string };
/** Those who have joined or whom the user joined; an unused invite has no name yet. */
export const peopleIn = (list: AllyListResult): ReadonlyArray<Person> =>
  list.allies.filter((ally): ally is Person => ally.name !== null);

/** What they wrote that the user has not dealt with, oldest first. */
export const waitingFrom = (ally: Ally): ReadonlyArray<AllyMessage> =>
  ally.messages.filter((message) => message.state === "waiting");

/** What the user's chief wrote to them that goes only on the user's word, oldest first. */
export const heldFor = (ally: Ally): ReadonlyArray<AllyMessage> =>
  ally.messages.filter((message) => message.state === "held");

/** Everything between the two that waits for the user. */
export const needsUser = (ally: Ally): ReadonlyArray<AllyMessage> =>
  ally.messages.filter(({ state }) => state === "waiting" || state === "held");

/** Each gives null after a failure it has reported. */
export function usePersonActions() {
  const gt = useGT();
  const m = useMessages();
  const environmentId = usePrimaryEnvironmentId();
  const quiet = { reportFailure: false };
  const invite = useAtomCommand(serverEnvironment.inviteAlly, quiet);
  const join = useAtomCommand(serverEnvironment.joinAlly, quiet);
  const send = useAtomCommand(serverEnvironment.sendToAlly, quiet);
  const decide = useAtomCommand(serverEnvironment.decideAllyMessage, quiet);
  const remove = useAtomCommand(serverEnvironment.removeAlly, quiet);
  const run =
    <I, A, E>(
      command: (value: {
        readonly environmentId: EnvironmentId;
        readonly input: I;
      }) => Promise<AtomCommandResult<A, E>>,
      title: string,
    ) =>
    async (input: I): Promise<A | null> => {
      if (environmentId === null) return null;
      const result = await command({ environmentId, input });
      if (result._tag === "Success") return result.value;
      if (!isAtomCommandInterrupted(result))
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title,
            description:
              thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
          }),
        );
      return null;
    };
  return {
    invite: run(invite, gt`Could not make an invite`),
    join: run(join, gt`Could not use this invite`),
    send: run(send, gt`Could not send your message`),
    decide: run(decide, gt`Could not pass this on`),
    remove: run(remove, gt`Could not remove this person`),
  };
}
