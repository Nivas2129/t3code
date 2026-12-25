import type { ProjectId, RunId } from "@t3tools/contracts/baseSchemas";
import type { ChiefNote } from "@t3tools/contracts/settings";

import { secretIn } from "./privateText.ts";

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

const REFUSALS_KEPT = 6;
const REFUSAL_OPENING = 'The user said no to "';
const REFUSAL =
  /^(?:please |pls )?(?:no|nope|nah|never|reject|decline|skip|ignore|leave|keep|drop it|nothing|do(?: not|n['’]?t)|i do(?: not|n['’]?t) (?:want|need|care)|not (?:needed|necessary|worth|doing|interested))\b/i;
/** Opens like a no and isn't one, or only puts it off. */
const NO_REFUSAL =
  /^(?:please |pls )?(?:no (?:problem|worries|issues?|objections?)|keep (?:going|it up|me|working)|nothing (?:else|more)|do(?: not|n['’]?t) (?:forget|wait|stop|worry|know))\b|\b(?:not now|not yet|not today|for now|right now|later|tomorrow|until|till)\b/i;

const shorten = (text: string, length: number) => {
  const line = text.replaceAll(/\s+/g, " ").trim();
  return line.length <= length ? line : `${line.slice(0, length - 1).trimEnd()}…`;
};

/** An answer from a card, as the app sends it: which card it was, and the user's words. */
export function cardAnswer(message: string): { title: string; words: string } | null {
  const [, title, words] = /^About "(.+?)"(?:, merged now)?: (.+)$/s.exec(message.trim()) ?? [];
  return title === undefined || words === undefined ? null : { title, words };
}

/**
 * The notebook after the user said no on a card, so that no chief or lead asks it again. Yes is for
 * once and stays out. The oldest of these make room for newer ones, before anything the user wrote.
 */
export function noteRefusal(
  notes: ReadonlyArray<ChiefNote>,
  input: {
    readonly title: string;
    readonly words: string;
    readonly now: number;
    readonly runId: RunId;
    readonly projectId?: ProjectId | undefined;
  },
): ReadonlyArray<ChiefNote> {
  const { title, words, runId, projectId } = input;
  if (!REFUSAL.test(words) || NO_REFUSAL.test(words) || secretIn(`${title}\n${words}`) !== null)
    return notes;
  const about = `${REFUSAL_OPENING}${shorten(title, 80)}"`;
  let next: ReadonlyArray<ChiefNote> = [
    // The same matter once, with what they said last.
    ...notes.filter(({ text }) => !text.startsWith(about)),
    {
      id: noteId(notes, input.now),
      text: `${about}: "${shorten(words, 100)}". Don't ask again.`,
      runId,
      ...(projectId === undefined ? {} : { projectId }),
    },
  ];
  for (;;) {
    const refusals = next.filter(({ text }) => text.startsWith(REFUSAL_OPENING));
    if (refusals.length <= REFUSALS_KEPT && notebookHasRoom(next)) return next;
    if (refusals.length <= 1) return notes;
    next = next.filter((note) => note !== refusals[0]);
  }
}
