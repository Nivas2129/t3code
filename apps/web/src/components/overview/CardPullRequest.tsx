import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { allowedPullRequestMergeMethods } from "@t3tools/client-runtime/pull-request-actions";
import type { ChiefCard } from "@t3tools/contracts/chiefCard";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PullRequestRef, PullRequestSummary } from "@t3tools/contracts/pullRequest";
import type { AfterWork } from "@t3tools/contracts/settings";
import { T, useGT, useMessages, msg, Var } from "gt-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { usePrimarySettings, useUpdatePrimarySettings } from "~/hooks/useSettings";
import { usePullRequestPreviewTarget } from "~/lib/openPullRequestLink";
import { cn } from "~/lib/utils";
import { linkedPullRequestDetailAtom, useSharedPullRequestSummary } from "~/state/pullRequests";
import { useEnvironmentQuery } from "~/state/query";
import { useUiStateStore } from "~/uiStateStore";

import { resolvePullRequestMergeMethod } from "../pullRequest/pullRequestDetail.logic";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { useInlineActionConfirm } from "../pullRequest/useInlineActionConfirm";
import {
  usePullRequestActionRunner,
  usePullRequestDefaultMergeMethodResolver,
} from "../pullRequest/usePullRequestActions";

const ASK_FIRST: AfterWork = { review: false, upTo: "report" };

export interface CardPullRequestState {
  readonly url: string;
  readonly reference: PullRequestRef;
  /** Null until the host has answered. */
  readonly summary: PullRequestSummary | null;
}

/** The pull request a card is about, as its host has it now. Null when there is none to show. */
export function useCardPullRequest(
  threadRef: ScopedThreadRef,
  card: ChiefCard,
): CardPullRequestState | null {
  const url = card.pullRequest ?? "";
  const target = usePullRequestPreviewTarget(
    threadRef.environmentId,
    url,
    card.projectId ?? undefined,
  );
  // Mounted for its answers, which land in the shared summary read below.
  useEnvironmentQuery(target === null ? null : linkedPullRequestDetailAtom(target));
  const summary = useSharedPullRequestSummary(target?.environmentId ?? null, target?.input ?? null);
  return target === null ? null : { url, reference: target.input, summary };
}

/** Where the change stands on its way to the people who use it. */
export function PullRequestProgress(props: {
  readonly summary: PullRequestSummary;
  /** What else there is to know before a merge. */
  readonly children?: ReactNode;
}) {
  const { state, baseBranch, checksState, mergeability, isDraft } = props.summary;
  const branch = <bdi className="font-medium text-foreground">{baseBranch}</bdi>;
  if (state === "merged")
    return (
      <Steps>
        <Step tone="done">
          <T>
            Merged into <Var>{branch}</Var>
          </T>
        </Step>
        <Step tone="open">
          <T>Not live yet</T>
        </Step>
      </Steps>
    );
  if (state === "closed")
    return (
      <Steps>
        <Step tone="bad">
          <T>Closed without a merge</T>
        </Step>
      </Steps>
    );
  return (
    <Steps>
      {props.children}
      {checksState === "passing" ? (
        <Step tone="done">
          <T>Checks pass</T>
        </Step>
      ) : checksState === "failing" ? (
        <Step tone="bad">
          <T>Checks fail</T>
        </Step>
      ) : checksState === "pending" ? (
        <Step tone="open">
          <T>Checks still run</T>
        </Step>
      ) : null}
      {isDraft === true ? (
        <Step tone="open">
          <T>Still a draft</T>
        </Step>
      ) : null}
      {mergeability === "conflicting" ? (
        <Step tone="bad">
          <T>Conflicts with its branch</T>
        </Step>
      ) : null}
      <Step tone="open">
        <T>
          Goes into <Var>{branch}</Var>
        </T>
      </Step>
    </Steps>
  );
}

const Steps = (props: { readonly children: ReactNode }) => (
  <ul className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
    {props.children}
  </ul>
);

const TONES = {
  done: "bg-success-foreground",
  open: "border border-current",
  bad: "bg-destructive-foreground",
} as const;

export const Step = (props: {
  readonly tone: keyof typeof TONES;
  readonly children: ReactNode;
}) => (
  <li className={cn("flex items-center gap-1.5", props.tone === "bad" && "text-foreground")}>
    <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", TONES[props.tone])} />
    <span>{props.children}</span>
  </li>
);

/** Merges in two taps and names the branch, which is what goes wrong most. */
export function MergeButton(props: {
  readonly threadRef: ScopedThreadRef;
  readonly url: string;
  readonly reference: PullRequestRef;
  readonly summary: PullRequestSummary;
  /** Possible, but not what to do next. */
  readonly quiet?: boolean;
  readonly onMerged: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId } = props.threadRef;
  const { reference, summary } = props;
  const { projectId } = reference;
  const rules = usePrimarySettings((settings) => settings.projectAfterWork);
  const update = useUpdatePrimarySettings();
  const projectDefault = usePullRequestDefaultMergeMethodResolver(environmentId, projectId);
  const confirm = useInlineActionConfirm(props.url);
  const { actionPending, perform } = usePullRequestActionRunner({
    environmentId,
    reference,
    headSha: summary.headSha,
    terminology: sourceControlClients.get(summary.provider).changeRequest,
    resolveMergeMethod: (detail) => {
      const allowed = allowedPullRequestMergeMethods(detail);
      if (allowed.length === 0)
        throw new Error(m(msg("No merge method is available for this repository.")));
      return resolvePullRequestMergeMethod(
        allowed,
        null,
        projectDefault(),
        useUiStateStore.getState().pullRequestMergeMethod,
      );
    },
    onSuccess: (_action, reply) => {
      const rule = rules[projectId] ?? ASK_FIRST;
      // One layer of a stack goes into the layer below it, which says nothing about the project.
      if (rule.base === undefined && !summary.stack)
        update({
          projectAfterWork: { ...rules, [projectId]: { ...rule, base: summary.baseBranch } },
        });
      // The host may only have queued it.
      if (reply?.state === "merged") props.onMerged();
    },
  });
  const armed = confirm.isArmed("merge");
  const label = actionPending ? gt`Merging` : armed ? gt`Really merge?` : gt`Merge`;
  return (
    <Button
      size="sm-pill"
      variant={summary.checksState === "failing" || props.quiet ? "outline" : "default"}
      className="max-w-full"
      aria-disabled={actionPending}
      {...(actionPending ? {} : confirm.props("merge", () => void perform("merge")))}
    >
      {actionPending ? <Spinner size="xs" /> : <PullRequestGlyph.merged aria-hidden />}
      <span className="truncate">{label}</span>
    </Button>
  );
}
