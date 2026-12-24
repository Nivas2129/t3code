import type { AllyMessage } from "@t3tools/contracts/ally";
import { T, Var } from "gt-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";

import { type Person, usePersonActions } from "./usePeople";

/** Why the chief's message was not sent by itself, and what to do with it. */
export function HeldActions(props: { readonly person: Person; readonly message: AllyMessage }) {
  const { person, message } = props;
  const { decide } = usePersonActions();
  const [busy, setBusy] = useState(false);
  const settle = async (decision: "send" | "discard") => {
    setBusy(true);
    await decide({ allyId: person.id, messageId: message.id, decision });
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-2 in-[li]:mt-1 in-[li]:items-end in-[li]:text-end">
      <p className="max-w-[60ch] text-xs text-pretty text-muted-foreground">
        <T>
          Not sent yet. <Var>{message.note}</Var> Send it to <Var>{person.name}</Var>?
        </T>
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm-pill" disabled={busy} onClick={() => void settle("send")}>
          <T>Send it</T>
        </Button>
        <Button
          size="sm-pill"
          variant="ghost-muted"
          disabled={busy}
          onClick={() => void settle("discard")}
        >
          <T>Don't send</T>
        </Button>
      </div>
    </div>
  );
}
