const luhn = (digits: string) => {
  let sum = 0;
  for (let index = 0; index < digits.length; index++) {
    const digit = Number(digits[digits.length - 1 - index]);
    const doubled = index % 2 === 1 ? digit * 2 : digit;
    sum += doubled > 9 ? doubled - 9 : doubled;
  }
  return sum % 10 === 0;
};
const isCard = (match: string) => {
  const digits = match.replaceAll(/\D/g, "");
  return digits.length >= 13 && digits.length <= 19 && luhn(digits);
};
/** Random enough for a key: no word, path or commit id mixes all three kinds at this length. */
const isKeyLike = (match: string) =>
  /[a-z]/.test(match) && /[A-Z]/.test(match) && (match.match(/\d/g)?.length ?? 0) >= 3;

const PRIVATE: ReadonlyArray<{
  readonly what: string;
  readonly pattern: RegExp;
  readonly accept?: (match: string) => boolean;
}> = [
  { what: "a private key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY/g },
  {
    what: "what looks like a key or token",
    pattern:
      /\b(?:sk|pk|rk)[-_][\w-]{16,}|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bglpat-[\w-]{16,}|\bxox[a-z]-[\w-]{10,}|\bA(?:KIA|SIA)[A-Z0-9]{16}\b|\bAIza[\w-]{30,}|\beyJ[\w-]{8,}\.[\w-]{8,}|\bbearer\s+[\w.~+/-]{16,}/gi,
  },
  {
    what: "an address with a password in it",
    pattern: /\b[a-z][\w+.-]*:\/\/[^\s/:@]*:[^\s/@]+@/gi,
  },
  {
    what: "a password or secret",
    pattern:
      /\b[\w-]*(?:password|passwd|passcode|secret|token|api[_ -]?key|access[_ -]?key|otp)\b["'`]*\s*(?:[:=]|\bis\b)\s*["'`]*(?=[^\s"'`]*\d)[^\s"'`]{4,}/gi,
  },
  {
    what: "what looks like a key or token",
    pattern: /(?<![\w/.-])[\w-]{32,}(?![\w/-]|\.\w)/g,
    accept: isKeyLike,
  },
  { what: "an email address", pattern: /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi },
  { what: "a card number", pattern: /(?<![\w-])\d(?:[ -]?\d){12,18}(?![\w-])/g, accept: isCard },
  {
    what: "an ID number",
    pattern: /\b\d{4}[ -]\d{4}[ -]\d{4}\b|\b[A-Z]{5}\d{4}[A-Z]\b|\b\d{3}-\d{2}-\d{4}\b/g,
  },
  {
    what: "a phone number",
    pattern:
      /(?<![\w./-])(?:\+\d[\d ()-]{8,16}\d|\(?\d{3}\)?[ -]\d{3}[ -]\d{4}|[6-9]\d{4}[ -]?\d{5})(?![\w/-]|\.\w)/g,
  },
  {
    what: "a link to one of your chats",
    pattern: /\bt3-?(?:code)?:\/\/\S+|\/(?:threads?|environments?)\/[0-9a-f]{8}-[0-9a-f-]{20,}/gi,
  },
  {
    what: "a folder on your computer",
    pattern: /(?:\/Users|\/home)\/[^\s/]+\/|\b[A-Z]:\\Users\\/g,
  },
];

/** What in a text no agent should pass on by itself, in words for the user. */
export const privateIn = (text: string): string | null =>
  PRIVATE.find(({ pattern, accept }) =>
    [...text.matchAll(pattern)].some(([match]) => accept?.(match) ?? true),
  )?.what ?? null;

/** What should not even be written down: keys, passwords, card and ID numbers. */
export const secretIn = (text: string): string | null =>
  PRIVATE.find(
    ({ what, pattern, accept }) =>
      !["an email address", "a phone number", "a folder on your computer"].includes(what) &&
      [...text.matchAll(pattern)].some(([match]) => accept?.(match) ?? true),
  )?.what ?? null;
