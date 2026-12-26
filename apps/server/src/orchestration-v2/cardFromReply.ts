const TITLE_LENGTH = 70;
const LINE_LENGTH = 180;

const plain = (text: string) =>
  text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/^\s*\|.*$/gm, " ")
    .replace(/!?\[([^\]]+)\]\([^)]*(?:\)|$)/g, "$1")
    .replace(/^\s*(?:[#>]+|[-*]|\d+\.)\s+|\*{1,3}|`/gm, "")
    .replace(/\\([_*])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/** Ends at a word, with a mark that it goes on. */
const cut = (text: string, length: number) =>
  text.length <= length ? text : `${text.slice(0, length).replace(/\s+\S*$/, "")}…`;

/** A card from what a chief wrote about a report, for when it made none: how it opens, and goes on. */
export function cardFromReply(reply: string): { title: string; line: string } | null {
  const text = plain(reply);
  if (text === "") return null;
  // "Noted." or "Done:" is no title yet.
  const [, opening = text, rest = ""] = /^(.{15,}?[.!?:])\s+(.*)$/s.exec(text) ?? [];
  // An opening too long for a title says it all in the line below as well.
  return opening.length > TITLE_LENGTH
    ? { title: cut(opening, TITLE_LENGTH), line: cut(text, LINE_LENGTH) }
    : { title: opening.replace(/[.:]$/, ""), line: cut(rest, LINE_LENGTH) };
}

/** The question a chief left at the end of a reply, where a busy reader misses it. */
export function questionFromReply(reply: string): { title: string; line: string } | null {
  const paragraphs = reply
    .split(/\n\s*\n/)
    .map(plain)
    .filter((paragraph) => paragraph !== "");
  // At most a short "Say so." may follow it.
  const [, before = "", question] =
    /^(.*?[.!?:]\s+)?([^.!?]+\?)(?:\s+[^?]{0,40})?$/s.exec(paragraphs.at(-1) ?? "") ?? [];
  if (question === undefined) return null;
  const context = cut(before.trim() || (paragraphs.length > 1 ? paragraphs[0]! : ""), LINE_LENGTH);
  return question.length > TITLE_LENGTH
    ? { title: cut(question, TITLE_LENGTH), line: cut(question, LINE_LENGTH) }
    : { title: question, line: context };
}

/** The user's own words in a request that quotes them, or else how it opens. */
export function titleFromRequest(request: string): string {
  const quoted = /\buser\b[^"“\n]{0,120}["“]([^"“”]{8,})["”]/i.exec(plain(request))?.[1];
  return cardFromReply(quoted ?? request)?.title ?? "";
}
