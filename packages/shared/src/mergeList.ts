import type { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { MergeNote } from "@t3tools/contracts/chiefCard";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";

import { visibleThreadPullRequests } from "./threadPullRequests.ts";

/** Nobody has touched it for so long that it is hardly what the user looks for. */
const OLD_AFTER_MS = 3 * 86_400_000;

export interface MergeThread {
  readonly id: ThreadId;
  readonly projectId: ProjectId;
  readonly pullRequests?: ReadonlyArray<ThreadPullRequestLink> | undefined;
  /** Whether it may still change them. */
  readonly working: boolean;
}

/** Why a pull request is better not merged yet. */
export type MergeHold =
  | { readonly kind: "after"; readonly numbers: ReadonlyArray<number> }
  | { readonly kind: "said"; readonly words: string }
  | { readonly kind: "draft" | "conflict" | "working" | "old" };

export interface MergeRow {
  readonly page: string;
  readonly link: ThreadPullRequestLink & {
    readonly snapshot: NonNullable<ThreadPullRequestLink["snapshot"]>;
  };
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly note: MergeNote | undefined;
  readonly hold: MergeHold | null;
}

/** One name for a pull request, whichever of its tabs a link opens. */
export const pullRequestPage = (url: string): string =>
  url
    .toLowerCase()
    .replace(/[?#].*$/, "")
    .replace(/(\/\d+)\/(?:files|commits|checks|changes)(?:\/.*)?$/, "$1")
    .replace(/\/+$/, "");

const RISKS = { low: 0, medium: 1, high: 3 } satisfies Record<MergeNote["risk"], number>;
const UNKNOWN_RISK = 2;

const place = ({ hold, note, link }: MergeRow) => {
  const held = hold === null ? 0 : hold.kind === "after" ? 100 : hold.kind === "old" ? 300 : 200;
  const risk = note === undefined ? UNKNOWN_RISK : RISKS[note.risk];
  return held + risk * 2 + (link.snapshot.checksState === "failing" ? 1 : 0);
};

/** Little to go by, but a small change is easier to look over and to take back. */
const size = ({ link: { snapshot } }: MergeRow) =>
  (snapshot.additions ?? 0) + (snapshot.deletions ?? 0);

/**
 * Every open pull request the threads work on, once: first what can be merged, the safest on top,
 * then what has to wait and why. One that builds on another waits until that one is in.
 */
export function resolveMergeList(
  threads: ReadonlyArray<MergeThread>,
  notes: ReadonlyArray<MergeNote>,
  now: number,
): ReadonlyArray<MergeRow> {
  const noteOf = new Map(notes.map((note) => [pullRequestPage(note.url), note]));
  const found = new Map<string, Omit<MergeRow, "hold" | "note"> & { readonly working: boolean }>();
  for (const { id, projectId, pullRequests, working } of threads)
    for (const link of visibleThreadPullRequests(pullRequests ?? [])) {
      const { snapshot } = link;
      // One the user only reviews is somebody else's to merge.
      if (snapshot === null || snapshot.state !== "open" || link.reviewTarget === true) continue;
      const page = pullRequestPage(link.url);
      const known = found.get(page);
      const own = known === undefined || link.source === "created";
      const fresher =
        known === undefined || known.link.snapshot.syncedAt < snapshot.syncedAt
          ? snapshot
          : known.link.snapshot;
      found.set(page, {
        page,
        link: { ...(own ? link : known.link), snapshot: fresher },
        threadId: own ? id : known.threadId,
        projectId: own ? projectId : known.projectId,
        working: working || known?.working === true,
      });
    }
  const heads = new Map(
    [...found.values()].map(({ link }) => [
      `${link.repository}\n${link.snapshot.headBranch}`,
      link,
    ]),
  );
  const rows = [...found.values()].map(({ working, ...row }): MergeRow => {
    const { link, page } = row;
    const { snapshot } = link;
    const note = noteOf.get(page);
    const base = heads.get(`${link.repository}\n${snapshot.baseBranch}`);
    const after = new Set([
      ...(base === undefined || base.number === link.number ? [] : [base.number]),
      ...(note?.after ?? []).flatMap((url) => {
        const other = found.get(pullRequestPage(url));
        return other === undefined || other.page === page ? [] : [other.link.number];
      }),
    ]);
    const touched = Date.parse(snapshot.updatedAt ?? link.linkedAt);
    const hold = ((): MergeHold | null => {
      if (now - touched > OLD_AFTER_MS) return { kind: "old" };
      if (after.size > 0) return { kind: "after", numbers: [...after] };
      if (snapshot.isDraft) return { kind: "draft" };
      if (snapshot.mergeability === "conflicting") return { kind: "conflict" };
      if (note !== undefined && note.waitsFor !== null)
        return { kind: "said", words: note.waitsFor };
      return working ? { kind: "working" } : null;
    })();
    return { ...row, note, hold };
  });
  return rows.sort(
    (left, right) =>
      place(left) - place(right) ||
      size(left) - size(right) ||
      left.link.linkedAt.localeCompare(right.link.linkedAt),
  );
}

export interface MergeStep {
  readonly url: string;
  readonly number: number;
  readonly gain: string;
  readonly step: string;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
}

/** What merged pull requests still need from the user, such as a deploy. */
export function resolveMergeSteps(
  threads: ReadonlyArray<Omit<MergeThread, "working">>,
  notes: ReadonlyArray<MergeNote>,
): ReadonlyArray<MergeStep> {
  const open = new Map(
    notes.flatMap((note) =>
      note.afterMerge == null
        ? []
        : [[pullRequestPage(note.url), { ...note, step: note.afterMerge }] as const],
    ),
  );
  const steps = new Map<string, MergeStep>();
  if (open.size > 0)
    for (const { id, projectId, pullRequests } of threads)
      for (const { url, number, snapshot, reviewTarget } of visibleThreadPullRequests(
        pullRequests ?? [],
      )) {
        const page = pullRequestPage(url);
        const note = open.get(page);
        if (note !== undefined && snapshot?.state === "merged" && reviewTarget !== true)
          steps.set(page, {
            url,
            number,
            gain: note.gain,
            step: note.step,
            threadId: id,
            projectId,
          });
      }
  return [...steps.values()];
}

/** From here on, one more pull request hides the others instead of helping. */
const MANY_WAITING = 10;

/** What a lead reads with a job while the user has more to merge than they get to. */
export function mergeBacklogWords(
  threads: ReadonlyArray<MergeThread>,
  projectId: ProjectId,
  now: number,
): string {
  const waiting = resolveMergeList(threads, [], now).filter(
    (row) => row.projectId === projectId && row.hold?.kind !== "old",
  ).length;
  return waiting < MANY_WAITING
    ? ""
    : `\n\n(${waiting} pull requests of this project already wait for the user to merge. Whatever the standing rule says, open one only for what this request itself names, and put what belongs together into one. Anything else you find: no work and no pull request yet, report it as a short list, best first, for them to choose from. Tell the workers.)`;
}
