import type { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { CHIEF_NOTE_MAX_CHARS, type ChiefNote } from "@t3tools/contracts/settings";
import { notebookHasRoom, noteId } from "@t3tools/shared/chiefNotebook";
import { secretIn } from "@t3tools/shared/privateText";
import { T, useGT } from "gt-react";
import { NotebookPenIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { usePrimarySettings, useUpdatePrimarySettings } from "~/hooks/useSettings";
import { useChiefCrew } from "~/hooks/useChiefs";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { textDirection } from "~/textDirection";

import type { CrewMember } from "./crew";
import { CrewSprite } from "./CrewSprite";

const NO_NOTES: ReadonlyArray<ChiefNote> = [];

function useNotebook(threadId: ThreadId) {
  const notes = usePrimarySettings((settings) => settings.chiefNotes[threadId]) ?? NO_NOTES;
  const update = useUpdatePrimarySettings();
  return {
    notes,
    save: (next: ReadonlyArray<ChiefNote>) => update({ chiefNotes: { [threadId]: next } }),
  };
}

/** What a chief keeps to in every chat to come, to read, change, add to and cross out. */
export function Notebook(props: {
  readonly threadId: ThreadId;
  readonly member: CrewMember | undefined;
}) {
  const gt = useGT();
  const { notes, save } = useNotebook(props.threadId);
  const projects = useProjects();
  const field = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const [crossedOut, setCrossedOut] = useState<{ note: ChiefNote; at: number } | null>(null);
  const text = draft.trim();
  // A stand-in for the id, which is as long wherever the clock stands.
  const written = [...notes, { id: "00000", text }];
  const full = text !== "" && !notebookHasRoom(written);
  const secret = secretIn(text) !== null;
  const crossOut = (note: ChiefNote) => {
    setCrossedOut({ note, at: notes.indexOf(note) });
    save(notes.filter((other) => other !== note));
    // The button that had the focus is gone.
    field.current?.focus();
  };
  const add = () => {
    if (text === "" || full || secret) return;
    save([...notes, { id: noteId(notes, Date.now()), text }]);
    setDraft("");
  };
  return (
    <section className="w-88 max-w-full" aria-label={gt`Notebook`}>
      <header className="flex items-end gap-2 border-b border-border px-2">
        <div className="min-w-0 flex-1 py-2.5">
          <h3 className="text-sm font-medium">
            <T>Notebook</T>
          </h3>
          <p className="mt-0.5 text-xs text-pretty text-muted-foreground">
            <T>What you said once and shouldn't have to say again.</T>
          </p>
        </div>
        <CrewSprite
          member={props.member}
          pose={notes.length === 0 ? "idle" : "working"}
          className="size-14 shrink-0"
        />
      </header>
      {notes.length === 0 && crossedOut === null ? (
        <p className="px-2 py-4 text-sm text-pretty text-muted-foreground">
          <T>
            Nothing yet. Say “always”, “never” or “from now on” in the chat and it lands here, or
            write it below.
          </T>
        </p>
      ) : (
        <ul className="max-h-72 overflow-y-auto">
          {notes.map((note) => (
            <li
              key={note.id}
              className="group/note flex items-start gap-1 border-b border-border/60 py-1 motion-safe:animate-step-in"
            >
              <div className="min-w-0 flex-1">
                <textarea
                  key={note.text}
                  rows={1}
                  aria-label={gt`Note`}
                  defaultValue={note.text}
                  maxLength={CHIEF_NOTE_MAX_CHARS}
                  dir={textDirection(note.text)}
                  className="field-sizing-content block w-full resize-none rounded-md bg-transparent px-2 py-1 text-sm outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    event.currentTarget.blur();
                  }}
                  onBlur={(event) => {
                    const changed = event.currentTarget.value.replaceAll(/\s+/g, " ").trim();
                    if (changed === note.text) return;
                    const next = notes.map((other) =>
                      other === note ? { ...note, text: changed } : other,
                    );
                    if (changed !== "" && notebookHasRoom(next) && secretIn(changed) === null)
                      save(next);
                    else event.currentTarget.value = note.text;
                  }}
                />
                {note.projectId === undefined ? null : (
                  <p className="truncate px-2 pb-1 text-xs text-muted-foreground">
                    {projects.find(({ id }) => id === note.projectId)?.title ?? (
                      <T>A project that is gone</T>
                    )}
                  </p>
                )}
              </div>
              <Button
                size="icon-xs"
                variant="ghost-muted"
                className="mt-0.5"
                aria-label={gt`Cross out: ${{ note: note.text }}`}
                onClick={() => crossOut(note)}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {crossedOut === null ? null : (
        <p
          role="status"
          className="flex items-center gap-2 border-b border-border/60 px-2 py-1 text-sm text-muted-foreground"
        >
          <span className="min-w-0 flex-1 truncate line-through">{crossedOut.note.text}</span>
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() => {
              save(notes.toSpliced(crossedOut.at, 0, crossedOut.note));
              setCrossedOut(null);
            }}
          >
            <T>Undo</T>
          </Button>
        </p>
      )}
      <form
        className="mt-2 flex items-end gap-2 px-2 pb-1"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <textarea
          ref={field}
          rows={1}
          value={draft}
          maxLength={CHIEF_NOTE_MAX_CHARS}
          aria-label={gt`New note`}
          aria-invalid={full || secret}
          placeholder={gt`Always, never, from now on…`}
          dir={textDirection(draft)}
          className="field-sizing-content min-h-8 min-w-0 flex-1 resize-none rounded-md border border-input bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onChange={(event) => setDraft(event.currentTarget.value.replaceAll("\n", " "))}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            add();
          }}
        />
        <Button type="submit" size="sm" disabled={text === "" || full || secret}>
          <T context="button, put a note in the notebook">Add</T>
        </Button>
      </form>
      {full || secret ? (
        <p role="alert" className="px-2 pb-1 text-xs text-warning-foreground">
          {secret ? (
            <T>This looks like it holds a password or key. Those don't belong in here.</T>
          ) : (
            <T>The notebook is full. Cross out something that no longer matters.</T>
          )}
        </p>
      ) : null}
    </section>
  );
}

/** Opens the notebook where the chat has its plain header. */
export function NotebookButton(props: { readonly threadRef: ScopedThreadRef }) {
  const member = useChiefCrew();
  // The notebook is a setting of the machine the chief is on.
  if (usePrimaryEnvironmentId() !== props.threadRef.environmentId) return null;
  return (
    <Popover>
      <PopoverTrigger render={<Button size="xs" variant="ghost-muted" className="ms-1 shrink-0" />}>
        <NotebookPenIcon />
        <T>Notebook</T>
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="start" initialFocus={false}>
        <Notebook threadId={props.threadRef.threadId} member={member} />
      </PopoverPopup>
    </Popover>
  );
}

/** What a chief wrote down in this run, right under its words, to take back at once. */
export function Noted(props: { readonly threadRef: ScopedThreadRef; readonly runId: RunId }) {
  const gt = useGT();
  const { notes, save } = useNotebook(props.threadRef.threadId);
  const local = usePrimaryEnvironmentId() === props.threadRef.environmentId;
  const projects = useProjects();
  const own = notes.filter(({ runId }) => runId === props.runId);
  if (!local || own.length === 0) return null;
  return (
    <ul className="mt-1.5 flex flex-col items-start gap-0.5">
      {own.map((note) => (
        <li
          key={note.id}
          className="flex min-h-7 max-w-full items-center gap-1.5 text-xs text-muted-foreground motion-safe:animate-step-in"
        >
          <NotebookPenIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="shrink-0 font-medium text-foreground">
            <T>Noted</T>
          </span>
          <span className="min-w-0 wrap-anywhere" dir={textDirection(note.text)}>
            {[projects.find(({ id }) => id === note.projectId)?.title, note.text]
              .filter(Boolean)
              .join(": ")}
          </span>
          <Button
            size="xs"
            variant="ghost-muted"
            aria-label={gt`Take back the note: ${{ note: note.text }}`}
            onClick={() => save(notes.filter((other) => other !== note))}
          >
            <T>Undo</T>
          </Button>
        </li>
      ))}
    </ul>
  );
}
