import type { Play } from "@t3tools/contracts/settings";
import { msg } from "gt-i18n";

export interface BuiltInPlay {
  readonly id: "review-loop" | "ship" | "polish" | "run-app" | "whats-next";
  readonly title: string;
  /** Sent to the agent untranslated, so every language gives the same instructions. */
  readonly prompt: string;
  /** Offered when the text names a pull request. */
  readonly takesPullRequest?: true;
}

export const BUILT_IN_PLAYS: ReadonlyArray<BuiltInPlay> = [
  {
    id: "review-loop",
    title: msg("Review until clean"),
    takesPullRequest: true,
    prompt:
      "Review {link} until it is clean. Have a fresh worker review it, on a different model than the author's when there is one. Pass the findings to the thread that wrote the change, or a new worker if there is none, and have them fixed and pushed. Then review again from scratch. Stop when a review finds nothing worth fixing, or after five rounds. Don't merge. Report the verdict, the number of rounds and what changed.",
  },
  {
    id: "ship",
    title: msg("Ship it"),
    takesPullRequest: true,
    prompt:
      "Ship {link}: commit and push what is left, open the pull request if there is none, fix failing checks, and merge once everything is green. Ask me first if a check can't be fixed or a reviewer objects. Report the merged link.",
  },
  {
    id: "polish",
    title: msg("Polish a screen"),
    prompt:
      "Polish {screen}. Open it running and look at it like a demanding designer: list what looks generic, cheap, cramped or unfinished, in light and dark, with empty, loading and error states. Fix the list, including motion and small interactions, then look again. Repeat until nothing is left. Report with before and after screenshots.",
  },
  {
    id: "run-app",
    title: msg("Run the app"),
    prompt:
      "Run {project} with everything it needs, such as its backend, from the current code. Reuse what is already running, restart what is stale, and tell me where to open it.",
  },
  {
    id: "whats-next",
    title: msg("What's next?"),
    prompt:
      "Look across all my projects. What is unfinished, what waits on me, and what should happen next? Give me three items at most, most valuable first, each with the thread or pull request link.",
  },
];

const PULL_REQUEST_LINK =
  /https?:\/\/[^\s)>\]]+\/(?:pull|pulls|pull-requests|merge_requests)\/\d+/i;
const SLOT = /\{[\p{L}\p{N} _-]{1,30}\}/u;

export const pullRequestLinkIn = (text: string): string | null =>
  PULL_REQUEST_LINK.exec(text)?.[0] ?? null;

/** Where the next part to fill in is, from `from` on and then from the start. */
export function nextPlaySlot(
  text: string,
  from = 0,
): { readonly start: number; readonly end: number; readonly name: string } | null {
  const find = (offset: number) => {
    const match = SLOT.exec(text.slice(offset));
    if (match === null) return null;
    const start = offset + match.index;
    return { start, end: start + match[0].length, name: match[0].slice(1, -1) };
  };
  return find(from) ?? (from > 0 ? find(0) : null);
}

/** The play's prompt with a pull request the user already pasted put in its first `{link}`. */
export function startPlay(prompt: string, typed: string): string {
  const link = pullRequestLinkIn(typed);
  return link === null ? prompt : prompt.replace("{link}", () => link);
}

/** Words a name does not end on, and the politeness it does not start with. */
const LOOSE_END = /[\s,.:;]+(?:a|an|and|at|by|for|from|in|it|of|on|or|the|to|what|with)$/iu;
const POLITE_START = /^(?:(?:please|pls|can you|could you|now|ok|okay)[\s,]+)+/iu;

/** A name for a play made from a habit: its first words, without the parts to fill in. */
export function playTitleFrom(prompt: string): string {
  const words = prompt
    .replace(new RegExp(SLOT, "gu"), " ")
    .trim()
    .replace(POLITE_START, "")
    .split(/\s+/);
  let title = words.slice(0, 5).join(" ").slice(0, 60);
  while (LOOSE_END.test(title)) title = title.replace(LOOSE_END, "");
  return title.charAt(0).toUpperCase() + title.slice(1);
}

export const newPlay = (id: string, prompt: string): Play => ({
  id,
  title: playTitleFrom(prompt) || prompt.slice(0, 60),
  prompt,
});
