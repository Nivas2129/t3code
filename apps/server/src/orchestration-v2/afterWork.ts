import type { AfterWork } from "@t3tools/contracts/settings";

const SHIP = {
  report: [],
  commit: ["commit it"],
  push: ["commit it", "push its branch"],
  "pull-request": ["commit it", "push its branch", "open a pull request"],
} satisfies Record<AfterWork["upTo"], ReadonlyArray<string>>;

/** Where pull requests of a project go. Empty when the user has not said. */
export const pullRequestBaseWords = (rule: AfterWork | undefined): string =>
  rule?.base === undefined
    ? ""
    : `\n\n(Pull requests in this project go into \`${rule.base}\` unless the request names another branch. Tell the worker.)`;

/** What a lead reads when a worker of its project ends. Empty when the user wants to be asked. */
export function afterWorkWords(rule: AfterWork | undefined): string {
  if (rule === undefined) return "";
  const steps = [
    ...(rule.review
      ? [
          "have a worker who did not write it review it and what matters fixed, for three rounds at most",
        ]
      : []),
    ...SHIP[rule.upTo],
  ].map((step) =>
    step === "open a pull request" && rule.base !== undefined
      ? `${step} into \`${rule.base}\``
      : step,
  );
  if (steps.length === 0) return "";
  return `\n\nUnless the request said otherwise, the user's standing rule for this project is their go-ahead, so don't ask: once the work does what was asked and its checks pass, ${steps.join(", then ")}, then report. Workers do these steps. Skip what is already done and work that changed no files. Never merge, force-push or push to the default branch unless the user asked for it; stop and ask when checks keep failing or something can't be undone.`;
}
