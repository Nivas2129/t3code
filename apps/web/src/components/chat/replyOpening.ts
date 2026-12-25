import { plainReply } from "~/hooks/useRunReply";

const ENOUGH = 200;
const LONGEST = 600;
/** Hiding less than this costs a click and saves nothing. */
const WORTH_FOLDING = 300;

/**
 * The first paragraphs of a long reply, or null when all of it should show. Whole blocks only, so
 * the Markdown still holds.
 */
export function replyOpening(text: string): string | null {
  const blocks: Array<string> = [];
  let fence = false;
  for (const line of text.trim().split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (line.trim() === "" && !fence) blocks.push("");
    else if (blocks.length === 0) blocks.push(line);
    else blocks[blocks.length - 1] += `${blocks.at(-1) === "" ? "" : "\n"}${line}`;
  }
  let opening = "";
  for (const block of blocks.filter((each) => each !== "")) {
    const next = opening === "" ? block : `${opening}\n\n${block}`;
    // A heading says nothing without what follows it.
    if (opening !== "" && !/(^|\n)#[^\n]*$/.test(opening))
      if (opening.length >= ENOUGH || next.length > LONGEST) break;
    opening = next;
  }
  return text.trim().length - opening.length < WORTH_FOLDING ? null : opening;
}

/** The first words of a reply on one line, for one the user need not read. */
export const replyLine = (text: string): string =>
  text
    .trim()
    .split("\n")
    .map(plainReply)
    .find((line) => line !== "") ?? "";
