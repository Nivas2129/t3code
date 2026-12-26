import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveCrewFloor } from "@t3tools/client-runtime/state/crew-floor";
import { resolveLiveWall } from "@t3tools/client-runtime/state/live-wall";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";

import { CrewSprite } from "~/components/overview/CrewSprite";
import { useQuickReplies } from "~/components/overview/useQuickReplies";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { SidebarInset } from "~/components/ui/sidebar";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
} from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useChiefCrew, useChiefProjects, useChiefThreads } from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useMarkThreadVisited } from "~/hooks/useThreadActions";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { isPlainShortcut } from "../inbox/inboxShortcuts";
import { DayView } from "./DayView";
import { JobBoard } from "./JobBoard";
import { LiveTile } from "./LiveTile";

/** The number keys reach this many tiles. */
const DIGITS = 9;

/** Tiles that change places slide there. */
function useSlide() {
  const list = useRef<HTMLUListElement>(null);
  const places = useRef<ReadonlyMap<string, readonly [number, number]>>(new Map());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates DOM nodes from where the last commit placed them.
  useLayoutEffect(() => {
    const now = new Map<string, readonly [number, number]>();
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const tile of list.current?.querySelectorAll<HTMLElement>("[data-live-tile]") ?? []) {
      const id = tile.dataset.liveTile!;
      const [x, y] = [tile.offsetLeft, tile.offsetTop];
      now.set(id, [x, y]);
      const from = places.current.get(id);
      if (still || from === undefined || (from[0] === x && from[1] === y)) continue;
      tile.animate(
        [{ transform: `translate(${from[0] - x}px, ${from[1] - y}px)` }, { transform: "none" }],
        { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
      );
    }
    places.current = now;
  });
  return list;
}

/** Everyone at work at once: watch it happen, and steer any of them without leaving. */
export function LivePage(props: { readonly view: "jobs" | "watch" | "day" }) {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const gt = useGT();
  const now = useNowMinute();
  const navigate = useNavigate();
  const projects = useChiefProjects();
  const threads = useChiefThreads();
  const chiefCrew = useChiefCrew();
  const markVisited = useMarkThreadVisited();
  const [since] = useState(() => Date.now());
  const [putAway, setPutAway] = useState<ReadonlySet<string>>(() => new Set());
  const { replies } = useQuickReplies();
  const list = useSlide();
  const tiles = resolveLiveWall(resolveCrewFloor(projects, threads, { now }), threads, {
    since,
    putAway,
  });
  const working = tiles.filter(({ kind }) => kind === "working").length;
  const onKey = useStableCallback((event: KeyboardEvent) => {
    if (!isPlainShortcut(event) || !/^[1-9]$/.test(event.key)) return;
    const field =
      list.current?.children[Number(event.key) - 1]?.querySelector<HTMLInputElement>("form input");
    if (!field) return;
    event.preventDefault();
    field.focus();
    field.scrollIntoView({ block: "nearest" });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window key listener held while mounted.
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);
  const columns = tiles.length === 4 ? 2 : Math.min(3, tiles.length);

  return (
    <SidebarInset
      {...workspaceAreaProps("live", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron}>
          <WorkspaceBreadcrumb ariaLabel={gt`Live breadcrumb`}>
            <WorkspaceBreadcrumbItem>
              <Link
                to="/overview"
                className="rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <T>Overview</T>
              </Link>
            </WorkspaceBreadcrumbItem>
            <WorkspaceBreadcrumbSeparator />
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T context="page that shows agents at work as it happens">Live</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <div className="ms-auto flex items-center gap-3 [-webkit-app-region:no-drag]">
            {working > 0 ? (
              <span className="text-xs tabular-nums text-muted-foreground max-sm:hidden">
                <T>
                  <Var>{working}</Var> working
                </T>
              </span>
            ) : null}
            <ToggleGroup
              aria-label={gt`What to show`}
              value={[props.view]}
              onValueChange={([view]) => {
                if (view !== undefined)
                  void navigate({
                    to: "/live",
                    search: view === "day" || view === "watch" ? { view } : {},
                  });
              }}
            >
              <Toggle value="jobs">
                <T context="everything the user has going on">Jobs</T>
              </Toggle>
              <Toggle value="watch">
                <T context="see agents work as it happens">Watch</T>
              </Toggle>
              <Toggle value="day">
                <T context="what agents did on one day">Day</T>
              </Toggle>
            </ToggleGroup>
          </div>
        </WorkspacePageHeader>
        {props.view === "day" || props.view === "jobs" ? (
          primaryEnvironmentId === null ? null : props.view === "day" ? (
            <DayView environmentId={primaryEnvironmentId} />
          ) : (
            <JobBoard environmentId={primaryEnvironmentId} />
          )
        ) : tiles.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia>
                <CrewSprite member={chiefCrew} pose="idle" className="size-28" />
              </EmptyMedia>
              <EmptyTitle>
                <T>Nobody is at work</T>
              </EmptyTitle>
              <EmptyDescription>
                <T>Whoever starts next shows up here, and you can steer them as they go.</T>
              </EmptyDescription>
            </EmptyHeader>
            <Button variant="outline" onClick={() => void navigate({ to: "/overview" })}>
              <T>Give someone a job</T>
            </Button>
          </Empty>
        ) : (
          <div
            data-live-scroll
            className="flex min-h-0 flex-1 scrollbar-gutter-both flex-col overflow-y-auto px-4 pt-2 pb-4"
          >
            <ul
              ref={list}
              aria-label={gt`Agents at work`}
              className="mx-auto grid w-full flex-1 auto-rows-[minmax(20rem,1fr)] gap-x-4 gap-y-3 md:grid-cols-2 xl:grid-cols-(--live-columns) data-[count=1]:max-w-4xl data-[count=1]:md:grid-cols-1"
              data-count={tiles.length}
              style={{ "--live-columns": `repeat(${columns}, minmax(0, 1fr))` } as CSSProperties}
            >
              {tiles.map((tile, index) => (
                <LiveTile
                  key={tile.thread.id}
                  tile={tile}
                  digit={index < DIGITS ? index + 1 : null}
                  replies={replies}
                  onPutAway={() => {
                    const { thread } = tile;
                    markVisited(
                      scopeThreadRef(thread.environmentId, thread.id),
                      new Date().toISOString(),
                    );
                    setPutAway((ids) => new Set([...ids, thread.latestRun?.runId ?? thread.id]));
                  }}
                />
              ))}
            </ul>
          </div>
        )}
      </div>
    </SidebarInset>
  );
}
