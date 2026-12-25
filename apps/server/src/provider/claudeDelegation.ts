import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderSkill } from "@t3tools/contracts/server";
import type { ClaudeHelperModel, ClaudeSettings } from "@t3tools/contracts/settings";

import type { ClaudeModelCatalog } from "./ClaudeModelCatalog.ts";

const FAMILIES = ["haiku", "sonnet", "opus", "fable"] as const;

const familyRank = (model: string) =>
  FAMILIES.findIndex((family) => model.toLowerCase().includes(family));

/** The cheaper model family for helpers and routine work beside `model`, if there is one to use. */
export function claudeHelperModel(
  settings: Partial<Pick<ClaudeSettings, "helperModel">> | undefined,
  model: string,
): Exclude<ClaudeHelperModel, "same"> | undefined {
  const helper = settings?.helperModel;
  return helper === undefined || helper === "same" || familyRank(helper) >= familyRank(model)
    ? undefined
    : helper;
}

/** What a thread is told about the subagents it starts, when they run on a cheaper model. */
export const helperModelInstructions = (model: string | undefined) =>
  model !== "haiku" && model !== "sonnet"
    ? ""
    : `
### Models for subagents

A subagent you start runs on ${model === "haiku" ? "Haiku" : "Sonnet"} unless you pick a model. That is right for finding, gathering, running checks and small clear edits. Pass \`model: "opus"\` to \`Agent\` when a miss would cost more than it saves: reviewing or disproving something, a hard bug, design, and changes to money, sign-in, data or migrations. Pick by the same rule for \`delegate_task\`.
`;

/**
 * pstack's skills refuse to load unless a user, or a brief, names them. These are the ones that say
 * how to do a job; the rest are about a chat, or set pstack up.
 */
const PSTACK_SKILLS: Readonly<Record<string, string>> = {
  "poteto-mode":
    "a feature, refactor or bug fix that must be finished and proven; costs more, so not for small edits",
  "figure-it-out": "a large migration or a change in many parts",
  architect: "a new module, or work where the wrong shape would be costly to undo",
  tdd: "a bug that a cheap local test can show",
  "blast-radius": "a small change that could break something elsewhere",
  interrogate: "an adversarial review of a risky change",
  "benchmark-checklist": "measuring speed",
  how: "explaining how something works",
  why: "finding out why it is the way it is",
  "technical-writing": "docs and README files",
  "create-verification-skill": "giving a project a way to check its own app",
  "show-me-your-work": "hours of unattended work whose decisions the user will check",
};

/** What a project's lead needs to choose for each worker: its model, and a skill to work by. */
export function leadDelegationInstructions(input: {
  readonly instanceId: ProviderInstanceId;
  readonly model: string;
  readonly settings: Partial<Pick<ClaudeSettings, "helperModel">> | undefined;
  readonly catalog: ClaudeModelCatalog;
  readonly skills: ReadonlyArray<Pick<ServerProviderSkill, "name">>;
}): string {
  const helper = claudeHelperModel(input.settings, input.model);
  const routine =
    helper === undefined
      ? undefined
      : input.catalog.models.find(({ model }) => !model.isCustom && model.slug.includes(helper))
          ?.model.slug;
  const names = new Set(input.skills.map(({ name }) => name));
  const skills = Object.entries(PSTACK_SKILLS).filter(([name]) => names.has(`pstack:${name}`));
  return [
    ...(routine === undefined
      ? []
      : [
          `### The model for a worker

A worker runs on your own model unless you pass \`modelSelection\` to \`t3_thread_launch\`. Decide it for each job:

- Routine: pass \`${JSON.stringify({ instanceId: input.instanceId, model: routine })}\`; it costs about half. Lookups, gathering facts, small edits you can describe exactly, copy and docs, version bumps, running checks, commits and pull request chores.
- Everything else: leave \`modelSelection\` out. Features, bugs whose cause is unknown, design, reviews, and anything about money, sign-in, security, data or migrations. In doubt, leave it out.
- A model the user named always wins. When a routine worker falls short, don't send it back twice: launch the job again without \`modelSelection\`.`,
        ]),
    ...(skills.length === 0
      ? []
      : [
          `### A skill for a worker

A worker can work by one of the user's pstack skills, but only when the message you send it names one: put \`$pstack:<name>\` alone on its last line. Pick the one that fits the job, and none when nothing does or the job is small. Describing the skill in words does nothing.

${skills.map(([name, use]) => `- \`$pstack:${name}\`: ${use}`).join("\n")}`,
        ]),
  ].join("\n\n");
}
