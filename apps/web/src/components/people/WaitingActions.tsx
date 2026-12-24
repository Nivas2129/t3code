import { T } from "gt-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { useChiefs } from "~/hooks/useChiefs";
import { useEnsureStaffThread } from "~/hooks/useOpenStaffThread";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { type Person, usePersonActions, waitingFrom } from "./usePeople";

/** What to do with everything a person wrote that nobody has dealt with yet. */
export function WaitingActions(props: {
  readonly person: Person;
  readonly onReply: () => void;
  readonly onDecided?: (decision: "hand-to-chief" | "read") => void;
}) {
  const { person } = props;
  const { decide } = usePersonActions();
  const environmentId = usePrimaryEnvironmentId();
  const ensureStaff = useEnsureStaffThread();
  const { chiefs } = useChiefs();
  const [busy, setBusy] = useState(false);
  const settle = async (decision: "hand-to-chief" | "read") => {
    setBusy(true);
    // The first message may come before the user ever opened the chief. Only this side knows which
    // model to make it with when no default is saved. People's mail goes to the first chief.
    if (
      decision === "hand-to-chief" &&
      (environmentId === null ||
        (await ensureStaff({ environmentId, chiefId: chiefs[0]?.id })) === null)
    ) {
      setBusy(false);
      return;
    }
    let settled = true;
    // One after the other, so the chief hears them in order.
    for (const { id } of waitingFrom(person)) {
      const done = await decide({ allyId: person.id, messageId: id, decision });
      if (done === null) settled = false;
    }
    setBusy(false);
    if (settled) props.onDecided?.(decision);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button size="sm-pill" disabled={busy} onClick={() => void settle("hand-to-chief")}>
        <T>Let my Chief handle it</T>
      </Button>
      <Button size="sm-pill" variant="outline" disabled={busy} onClick={props.onReply}>
        <T context="verb, answer a message">Reply</T>
      </Button>
      <Button
        size="sm-pill"
        variant="ghost-muted"
        disabled={busy}
        onClick={() => void settle("read")}
      >
        <T>Nothing to do</T>
      </Button>
    </div>
  );
}
