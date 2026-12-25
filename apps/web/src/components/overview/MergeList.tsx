import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isStaffThread } from "@t3tools/client-runtime/state/staff-inbox";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { MergeNote } from "@t3tools/contracts/chiefCard";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type MergeHold, type MergeRow, resolveMergeList } from "@t3tools/shared/mergeList";
import { T, useGT, Var } from "gt-react";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { useCrew } from "~/hooks/useChiefs";
import { useOpenPrLink, usePullRequestPreviewTarget } from "~/lib/openPullRequestLink";
import { useProject } from "~/state/entities";
import { useSharedPullRequestSummary } from "~/state/pullRequests";
import { textDirection } from "~/textDirection";

import { MergeButton, PullRequestProgress, Step } from "./CardPullRequest";
import type { CrewMember } from "./crew";
import { CrewFace } from "./CrewSprite";
import { TaskCard, taskCardTitle } from "./TaskCard";

/** As many as leave room for the chat below. */
const ON_CARD = 3;

export interface ListedPullRequest extends MergeRow {
  readonly environmentId: EnvironmentId;
}

/** Every open pull request of these threads, in the order to merge them. */
export function mergeRows(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  notes: ReadonlyArray<MergeNote>,
  now: string,
): ReadonlyArray<ListedPullRequest> {
  const shown = threads.filter(
    ({ archivedAt, deletedAt, pullRequests }) =>
      archivedAt === null && deletedAt === null && pullRequests.length > 0,
  );
  const environments = new Map(shown.map(({ id, environmentId }) => [id, environmentId]));
  return resolveMergeList(
    shown.map((thread) => {
      const status = resolveThreadListRowStatus(thread);
      return {
        ...thread,
        // Staff is busy all the time, with other things.
        working:
          !isStaffThread(thread) &&
          (status === "working" || status === "preparing" || status === "waiting"),
      };
    }),
    notes,
    Date.parse(now),
  ).flatMap((row) => {
    const environmentId = environments.get(row.threadId);
    return environmentId === undefined ? [] : [{ ...row, environmentId }];
  });
}

const RISK_TONES = { low: "done", medium: "open", high: "bad" } as const;

function Risk(props: { readonly risk: MergeNote["risk"] }) {
  return (
    <Step tone={RISK_TONES[props.risk]}>
      {props.risk === "low" ? (
        <T>Low risk</T>
      ) : props.risk === "medium" ? (
        <T>Some risk</T>
      ) : (
        <T>High risk</T>
      )}
    </Step>
  );
}

function Hold(props: { readonly hold: MergeHold }) {
  const { hold } = props;
  // The rest is said by the state of the pull request itself.
  if (hold.kind === "after") {
    const numbers = hold.numbers.map((number) => `#${number}`).join(", ");
    return (
      <Step tone="open">
        <T>
          Goes in after <Var>{numbers}</Var>
        </T>
      </Step>
    );
  }
  if (hold.kind === "said")
    return (
      <Step tone="open">
        <T>
          Waits for: <Var>{hold.words}</Var>
        </T>
      </Step>
    );
  return hold.kind === "working" ? (
    <Step tone="open">
      <T>Still being worked on</T>
    </Step>
  ) : null;
}

function Row(props: {
  readonly row: ListedPullRequest;
  readonly onMerged: (row: ListedPullRequest) => void;
}) {
  const { row } = props;
  const { environmentId, link, projectId, note, hold } = row;
  const threadRef = scopeThreadRef(environmentId, row.threadId);
  const target = usePullRequestPreviewTarget(environmentId, link.url, projectId);
  const summary = useSharedPullRequestSummary(environmentId, target?.input ?? null);
  const project = useProject({ environmentId, projectId });
  const member = useCrew().get(projectId);
  const open = useOpenPrLink(threadRef);
  const { title } = link.snapshot;
  const headline = note?.gain ?? title;
  // Merging these does something else than it says, or can't work.
  const canMerge =
    hold === null || hold.kind === "said" || hold.kind === "old" || hold.kind === "working";
  return (
    <li className="group/crew flex min-w-0 items-start gap-2.5 py-2.5">
      {member === undefined ? null : <CrewFace member={member} lit className="m-0 mt-0.5 size-6" />}
      <div className="min-w-0 flex-1">
        <button
          type="button"
          className="block max-w-full cursor-pointer rounded-sm text-start text-sm leading-snug font-medium text-pretty wrap-anywhere outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          dir={textDirection(headline)}
          onClick={(event) => open(event, link.url)}
        >
          {headline}
        </button>
        <p className="mt-0.5 truncate text-xs text-muted-foreground" dir="auto">
          {[project?.title, `#${link.number}`, note === undefined ? undefined : title]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {summary === null ? null : (
          <PullRequestProgress summary={summary}>
            {note === undefined ? null : <Risk risk={note.risk} />}
            {hold === null ? null : <Hold hold={hold} />}
          </PullRequestProgress>
        )}
      </div>
      {summary?.state === "merged" ? (
        <span className="flex h-7 shrink-0 items-center gap-1 text-sm text-success-foreground motion-safe:animate-step-in">
          <CheckIcon aria-hidden className="size-4" />
          <T>Merged</T>
        </span>
      ) : canMerge && summary?.state === "open" && target !== null ? (
        <span className="shrink-0">
          <MergeButton
            threadRef={threadRef}
            url={link.url}
            reference={target.input}
            summary={summary}
            quiet={hold !== null}
            onMerged={() => props.onMerged(row)}
          />
        </span>
      ) : null}
    </li>
  );
}

function Rows(props: {
  readonly rows: ReadonlyArray<ListedPullRequest>;
  readonly onMerged: (row: ListedPullRequest) => void;
}) {
  return (
    <ul className="divide-y divide-border/60">
      {props.rows.map((row) => (
        <Row key={row.page} row={row} onMerged={props.onMerged} />
      ))}
    </ul>
  );
}

const isReady = ({ hold }: MergeRow) => hold === null;
const isOld = ({ hold }: MergeRow) => hold?.kind === "old";

/** All that is ready to merge on one card, the safest on top. */
export function MergeListCard(props: {
  readonly rows: ReadonlyArray<ListedPullRequest>;
  readonly member: CrewMember | undefined;
  readonly since: string;
  readonly onShowAll: () => void;
  readonly onMerged: (row: ListedPullRequest) => void;
}) {
  const gt = useGT();
  const { rows, onShowAll } = props;
  const ready = rows.filter(isReady);
  const waiting = rows.length - ready.length;
  return (
    <TaskCard
      label={gt`Ready to merge`}
      member={props.member}
      needsUser
      since={props.since}
      title={
        <button type="button" className={taskCardTitle} onClick={onShowAll}>
          <MergeTitle count={ready.length} />
        </button>
      }
      from={<T>Safest first</T>}
      actions={
        ready.length > ON_CARD || waiting > 0 ? (
          <Button size="sm-pill" variant="outline" onClick={onShowAll}>
            <T>Show the whole list</T>
          </Button>
        ) : null
      }
    >
      <Rows rows={ready.slice(0, ON_CARD)} onMerged={props.onMerged} />
    </TaskCard>
  );
}

/** Said in full either way, as languages count differently. */
const MergeTitle = (props: { readonly count: number }) =>
  props.count === 1 ? (
    <T>1 pull request ready to merge</T>
  ) : (
    <T>
      <Var>{props.count}</Var> pull requests ready to merge
    </T>
  );

function Group(props: { readonly title: ReactNode; readonly children: ReactNode }) {
  return (
    <section>
      <h3 className="text-sm font-semibold">{props.title}</h3>
      {props.children}
    </section>
  );
}

export function MergeListDialog(props: {
  readonly rows: ReadonlyArray<ListedPullRequest>;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onMerged: (row: ListedPullRequest) => void;
}) {
  const { rows, onMerged } = props;
  const ready = rows.filter(isReady);
  const old = rows.filter(isOld);
  const waiting = rows.filter((row) => !isReady(row) && !isOld(row));
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPopup className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <MergeTitle count={ready.length} />
          </DialogTitle>
          <DialogDescription>
            <T>From the top down is the safest order. One that builds on another waits for it.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {ready.length === 0 ? null : <Rows rows={ready} onMerged={onMerged} />}
          {waiting.length === 0 ? null : (
            <Group title={<T>Not yet</T>}>
              <Rows rows={waiting} onMerged={onMerged} />
            </Group>
          )}
          {old.length === 0 ? null : (
            <Group title={<T>Untouched for three days or more</T>}>
              <Rows rows={old} onMerged={onMerged} />
            </Group>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
