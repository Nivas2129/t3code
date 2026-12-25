/** Opens what the board tells the teacher in the learner's name; the page shows that itself. */
export const LEARN_BOARD_MESSAGE = "[From the board]";

const APP_NOTE = /\n\n\((?:For you, from the app\.|At the step ")[\s\S]*$/;

/** A question to the teacher, with what the learner has in front of them. */
export const learnQuestion = (
  words: string,
  at: { readonly title: string; readonly code: string | undefined } | undefined,
): string =>
  at === undefined
    ? words
    : `${words}\n\n(At the step "${at.title}".${at.code === undefined ? "" : ` My code so far:\n\`\`\`\n${at.code}\n\`\`\``})`;

/** What the learner themselves wrote of a message, or null for one from the board. */
export const learnerWords = (text: string): string | null =>
  text.startsWith(LEARN_BOARD_MESSAGE) ? null : text.replace(APP_NOTE, "").trim();
