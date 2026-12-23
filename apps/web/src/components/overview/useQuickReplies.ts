import { part, plural, useGT } from "gt-react";

import { usePrimaryEnvironmentId } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQueryData } from "~/state/query";

import type { ReplyChip } from "./ReplyChips";

const REPLY_LIMIT = 3;
/** Sent as typed, so agents read the same words in every language. */
const DEFAULT_REPLIES = ["Commit and push", "Open a pull request", "What is left?"] as const;

/** What the user usually says to a result, topped up with what most people do. */
export function useQuickReplies() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const habits =
    useEnvironmentQueryData(
      environmentId === null ? null : projectEnvironment.promptHabits({ environmentId, input: {} }),
    )?.habits ?? [];
  const usual = habits.filter((habit) => habit.kind === "reply");
  const replies: ReadonlyArray<ReplyChip> = [
    ...usual.map(({ text, count }) => ({
      text,
      hint: gt`You have sent this ${plural({ count }, { one: part`${{ count }} time`, other: part`${{ count }} times` })}`,
    })),
    ...DEFAULT_REPLIES.filter(
      (text) => !usual.some((habit) => habit.text.toLowerCase() === text.toLowerCase()),
    ).map((text) => ({ text })),
  ].slice(0, REPLY_LIMIT);
  return { habits, replies };
}
