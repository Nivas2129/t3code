import { LEARN_NOTE_MAX_CHARS, type LearnNote } from "@t3tools/contracts/learn";
import { T, useGT } from "gt-react";
import { PlusIcon, UserRoundIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";
import { Textarea } from "~/components/ui/textarea";

import { useLearnActions } from "./useLearn";

/** What every teacher knows about the learner, for them to correct. */
export function LearnerNotes({ notes }: { readonly notes: ReadonlyArray<LearnNote> }) {
  const gt = useGT();
  const { note } = useLearnActions();
  const [draft, setDraft] = useState("");
  const add = async () => {
    if (draft.trim() !== "" && (await note({ text: draft })) !== null) setDraft("");
  };
  return (
    <Popover>
      <PopoverTrigger render={<Button size="xs" variant="ghost-muted" />}>
        <UserRoundIcon />
        <T>About you</T>
      </PopoverTrigger>
      <PopoverPopup align="end" width="lg">
        <PopoverTitle>
          <T>What your teachers know about you</T>
        </PopoverTitle>
        <p className="mt-1.5 text-xs text-muted-foreground">
          <T>They note how you learn best and read this before every lesson.</T>
        </p>
        <ul className="-ms-2.5 mt-2 flex flex-col">
          {notes.map(({ id, text }) => (
            <li
              key={id}
              className="flex items-start gap-1 border-b border-border py-1 last:border-b-0"
            >
              <div className="min-w-0 flex-1 text-sm [&_textarea]:resize-none">
                <Textarea
                  key={text}
                  unstyled
                  rows={1}
                  size="sm"
                  defaultValue={text}
                  maxLength={LEARN_NOTE_MAX_CHARS}
                  aria-label={gt`Note`}
                  onBlur={(event) => {
                    const words = event.target.value.trim();
                    if (words !== "" && words !== text) void note({ id, text: words });
                  }}
                />
              </div>
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Forget this`}
                title={gt`Forget this`}
                onClick={() => void note({ id, text: "" })}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="mt-2 flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <Input
            size="sm"
            value={draft}
            maxLength={LEARN_NOTE_MAX_CHARS}
            placeholder={gt`I know Python well, C a little`}
            aria-label={gt`Tell your teachers something`}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button
            type="submit"
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Add`}
            disabled={draft.trim() === ""}
          >
            <PlusIcon />
          </Button>
        </form>
      </PopoverPopup>
    </Popover>
  );
}
