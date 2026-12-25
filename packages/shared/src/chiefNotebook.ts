import type { ProjectId, RunId } from "@t3tools/contracts/baseSchemas";
import type { ChiefNote } from "@t3tools/contracts/settings";

/** Codex cuts a context entry at 4,000 bytes, and every chief reads its notebook again and again. */
const NOTEBOOK_MAX_BYTES = 3_600;

/** The notebook as its chief reads it. */
export const notebookText = (notes: ReadonlyArray<ChiefNote>): string =>
  notes.length === 0
    ? "Your notebook is empty now."
    : [
        "Your notebook: what the user told you to keep to. The newest copy counts. Follow it like their own words, and pass on with a job what concerns it.",
        ...notes.map(
          ({ id, text, projectId }) =>
            `- [${id}] ${text}${projectId === undefined ? "" : ` (only project ${projectId}, whose lead is sent this line)`}`,
        ),
      ].join("\n");

export const notebookHasRoom = (notes: ReadonlyArray<ChiefNote>): boolean =>
  new TextEncoder().encode(notebookText(notes)).length <= NOTEBOOK_MAX_BYTES;

/** What a project's lead reads of it with a job. Empty when there is nothing. */
export function projectNotes(
  notes: ReadonlyArray<ChiefNote> | undefined,
  projectId: ProjectId,
): string {
  const own = (notes ?? []).filter((note) => note.projectId === projectId);
  return own.length === 0
    ? ""
    : `\n\n(The user's standing notes for this project. They hold unless this request says otherwise; tell a worker those that concern it.\n${own.map(({ text }) => `- ${text}`).join("\n")})`;
}

/** Short, as the chief names a note by it. */
export function noteId(notes: ReadonlyArray<ChiefNote>, now: number): string {
  const id = now.toString(36).slice(-5);
  return notes.some((note) => note.id === id) ? noteId(notes, now + 1) : id;
}

/** The notebook after the chief wrote in it, or why it can't. */
export function writeNote(
  notes: ReadonlyArray<ChiefNote>,
  input: {
    readonly now: number;
    readonly runId: RunId;
    readonly note?: string | undefined;
    readonly replaces?: string | undefined;
    readonly projectId?: ProjectId | undefined;
  },
): ReadonlyArray<ChiefNote> | { readonly refused: string } {
  const { note, replaces, projectId, runId } = input;
  const at = notes.findIndex(({ id }) => id === replaces);
  if (replaces !== undefined && at === -1)
    return { refused: `There is no note ${replaces}. ${notebookText(notes)}` };
  if (note === undefined)
    return replaces === undefined
      ? { refused: "Give a note to write, or the note it replaces to take that one out." }
      : notes.filter((_, index) => index !== at);
  if (at === -1 && notes.some(({ text }) => text.toLowerCase() === note.toLowerCase()))
    return notes;
  const written: ChiefNote = {
    id: noteId(notes, input.now),
    text: note,
    runId,
    ...(projectId === undefined ? {} : { projectId }),
  };
  const next = at === -1 ? [...notes, written] : notes.with(at, written);
  return notebookHasRoom(next)
    ? next
    : { refused: "The notebook is full. Merge or take out notes that no longer matter first." };
}
