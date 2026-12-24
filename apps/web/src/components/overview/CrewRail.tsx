import { useAtomValue } from "@effect/atom-react";
import {
  type CrewState,
  type CrewStation,
  resolveCrewFloor,
} from "@t3tools/client-runtime/state/crew-floor";
import { resolveStaffInbox } from "@t3tools/client-runtime/state/staff-inbox";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import {
  LayoutListIcon,
  PanelLeftOpenIcon,
  PlusIcon,
  SettingsIcon,
  UserPlusIcon,
} from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { type ReactNode, useEffect, useState } from "react";

import { isCommandPaletteOpen, openCommandPalette } from "~/commandPaletteBus";
import {
  resolveAdjacentThreadId,
  threadShortcutContext,
  useThreadJumpHintsVisible,
} from "~/components/Sidebar.logic";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useSidebar } from "~/components/ui/sidebar";
import {
  chiefOfShell,
  useChiefProjects,
  useChiefs,
  useChiefThreads,
  useCrew,
} from "~/hooks/useChiefs";
import { useCrewView } from "~/hooks/useCrewView";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useOpenStaffThread } from "~/hooks/useOpenStaffThread";
import { useStableCallback } from "~/hooks/useStableCallback";
import {
  resolveShortcutCommand,
  shortcutLabelForCommand,
  threadJumpCommandForIndex,
  threadJumpIndexFromCommand,
  threadTraversalDirectionFromCommand,
} from "~/keybindings";
import { cn } from "~/lib/utils";
import { isModelPickerOpen } from "~/modelPickerVisibility";
import { blockConfirmationShortcut, isInsideKeybindingCapture } from "~/shortcuts/dispatcher";
import { useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { resolveThreadRouteRef } from "~/threadRoutes";

import { openAddPerson, peopleIn, type Person, usePeople, waitingFrom } from "../people/usePeople";
import { crewById, type CrewMember } from "./crew";
import { CrewFace } from "./CrewSprite";

const DOT = {
  needs: { className: "bg-warning", label: msg("Needs you") },
  working: { className: "bg-info", label: msg("Working") },
  done: { className: "bg-success", label: msg("Finished") },
} as const;

function RailFace(props: {
  readonly member: CrewMember | undefined;
  readonly name: string;
  readonly state: CrewState;
  readonly active: boolean;
  /** The key that opens it, shown while its modifier is held. */
  readonly jumpLabel: string | null;
  /** Someone else's Chief of Staff, ringed to tell it from the user's own crew. */
  readonly person?: boolean;
  readonly onOpen: () => void;
}) {
  const m = useMessages();
  const dot = props.state === "asleep" ? null : DOT[props.state];
  return (
    <li>
      <SharedTooltipTrigger
        side="right"
        render={
          <button
            type="button"
            aria-label={dot ? `${props.name}, ${m(dot.label)}` : props.name}
            aria-current={props.active ? "page" : undefined}
            onClick={props.onOpen}
            className="group/crew relative flex size-13 cursor-pointer items-center justify-center rounded-2xl outline-none transition-colors duration-150 hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:crew-rail-here"
          />
        }
        label={
          <>
            <span className="font-medium">{props.name}</span>
            {dot ? <span className="ms-1.5 text-muted-foreground">{m(dot.label)}</span> : null}
          </>
        }
      >
        {props.member ? (
          <CrewFace
            member={props.member}
            lit
            className={cn(
              "m-0 size-9.5",
              props.person && "ring-1 ring-sidebar-foreground/50 ring-offset-2 ring-offset-sidebar",
            )}
          />
        ) : (
          <span className="flex size-9.5 items-center justify-center rounded-full bg-sidebar-foreground/12 text-sm font-medium">
            {props.name.slice(0, 1).toUpperCase()}
          </span>
        )}
        {props.jumpLabel !== null ? (
          <span aria-hidden className="absolute right-0.5 bottom-0.5 rounded bg-sidebar">
            <Kbd>{props.jumpLabel}</Kbd>
          </span>
        ) : dot ? (
          <span
            aria-hidden
            // A new state arrives with one ripple.
            key={props.state}
            className={cn(
              "absolute right-1.5 bottom-1.5 size-3 rounded-full border-2 border-sidebar",
              "after:absolute after:inset-0 after:rounded-full after:bg-inherit after:opacity-0 motion-safe:after:animate-step-ping",
              dot.className,
            )}
          />
        ) : null}
      </SharedTooltipTrigger>
    </li>
  );
}

function RailButton(props: {
  readonly label: string;
  readonly active?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      side="right"
      render={
        <Button
          size="icon"
          variant={props.active ? "secondary" : "ghost-muted"}
          aria-label={props.label}
          aria-current={props.active ? "page" : undefined}
          onClick={props.onClick}
        />
      }
      label={props.label}
    >
      {props.children}
    </SharedTooltipTrigger>
  );
}

/** Projects nobody has talked to yet; picking one opens its lead. */
function StartPopover(props: {
  readonly stations: ReadonlyArray<CrewStation>;
  readonly crew: ReadonlyMap<string, CrewMember>;
  readonly onOpen: (station: CrewStation) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  if (props.stations.length === 0)
    return (
      <RailButton
        label={gt`Add a project`}
        onClick={() => openCommandPalette({ open: "add-project" })}
      >
        <PlusIcon />
      </RailButton>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button size="icon" variant="ghost-muted" aria-label={gt`Talk to another project`} />
        }
      >
        <PlusIcon />
      </PopoverTrigger>
      <PopoverPopup side="right" align="end">
        <p className="mb-2 text-sm font-medium">
          <T>Talk to another project</T>
        </p>
        <ul className="grid grid-cols-3 gap-1 sm:grid-cols-4">
          {props.stations.map((station) => {
            const member = props.crew.get(station.project.id);
            return (
              <li key={`${station.project.environmentId}:${station.project.id}`}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    props.onOpen(station);
                  }}
                  className="group/crew flex w-24 cursor-pointer flex-col items-center gap-1.5 rounded-lg px-1.5 py-2 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {member ? <CrewFace member={member} lit className="m-0 size-10" /> : null}
                  <span className="max-w-full truncate">{station.project.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <Button
          size="sm"
          variant="ghost-muted"
          className="mt-1"
          onClick={() => {
            setOpen(false);
            openCommandPalette({ open: "add-project" });
          }}
        >
          <PlusIcon />
          <T>Add a project</T>
        </Button>
      </PopoverPopup>
    </Popover>
  );
}

/** The chief and everyone with work, as faces. Stands in for the closed sidebar. */
export function CrewRail() {
  const shown = useCrewView();
  return (
    <div
      data-crew-rail={shown ? "" : undefined}
      inert={!shown}
      className="hidden h-dvh w-0 shrink-0 overflow-hidden bg-sidebar data-crew-rail:w-22 md:block [[data-panel-animations=true]_&]:motion-safe:transition-[width] [[data-panel-animations=true]_&]:motion-safe:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:motion-safe:ease-out"
    >
      {shown ? <Rail /> : null}
    </div>
  );
}

function Rail() {
  const gt = useGT();
  const now = useNowMinute();
  const navigate = useNavigate();
  const openStaff = useOpenStaffThread();
  const { toggleSidebar } = useSidebar();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const environmentId = usePrimaryEnvironmentId();
  const projects = useChiefProjects();
  const threads = useChiefThreads();
  const allThreads = useQuietThreadShells();
  const { chiefs, active } = useChiefs();
  const crew = useCrew();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const routeRef = resolveThreadRouteRef(useParams({ strict: false }));
  const routeThread =
    routeRef === null
      ? undefined
      : threads.find(
          (thread) =>
            thread.id === routeRef.threadId && thread.environmentId === routeRef.environmentId,
        );

  const stations = Object.values(resolveCrewFloor(projects, threads, { now }).stations).flat();
  const started = new Set(
    threads.flatMap((thread) =>
      thread.archivedAt === null && thread.deletedAt === null
        ? [`${thread.environmentId}:${thread.projectId}`]
        : [],
    ),
  );
  const keyOf = ({ project }: CrewStation) => `${project.environmentId}:${project.id}`;
  // Oldest project first and nobody ever moves, so a face and its key can be learned.
  const busy = stations
    .filter((station) => started.has(keyOf(station)))
    .sort((left, right) => left.project.createdAt.localeCompare(right.project.createdAt));
  const quiet = stations.filter((station) => !started.has(keyOf(station)));

  const chiefThreads = allThreads.filter(
    (thread) =>
      thread.source.staffRole === "chief" &&
      thread.archivedAt === null &&
      thread.environmentId === environmentId,
  );
  const seats = (chiefs.length < 2 ? [undefined] : chiefs).map((chief) => {
    const thread =
      chief === undefined
        ? chiefThreads[0]
        : chiefThreads.find((candidate) => candidate.id === chief.threadId);
    // The one on screen has a face per project below; the others answer for all of theirs.
    const news = resolveStaffInbox(
      chief === active
        ? thread === undefined
          ? []
          : [thread]
        : allThreads.filter((candidate) => chiefOfShell(chiefs, candidate) === chief),
      { now },
    );
    const status = thread && resolveThreadListRowStatus(thread);
    const state: CrewState =
      news.focus.length > 0
        ? "needs"
        : news.feed.length > 0
          ? news.feed[0]!.reason === "done"
            ? "done"
            : "needs"
          : status === "working" || status === "preparing" || status === "waiting"
            ? "working"
            : "asleep";
    return {
      key: chief === undefined ? "chief" : `chief:${chief.id}`,
      name: chief?.name ?? gt`Chief of Staff`,
      member: crewById(chief?.crew),
      state,
      thread,
      open: () =>
        environmentId === null
          ? undefined
          : void openStaff({ environmentId, chiefId: chief?.id, existing: thread?.id }),
    };
  });
  const open = ({ project, lead }: CrewStation) =>
    void openStaff({
      environmentId: project.environmentId,
      projectId: project.id,
      existing: lead?.id,
    });

  const people = peopleIn(usePeople());
  const openPerson = ({ id }: Person) =>
    void navigate({ to: "/people/$allyId", params: { allyId: id } });

  const seat = seats.find(({ thread }) => thread !== undefined && thread.id === routeThread?.id);
  const places = [
    ...seats,
    ...busy.map((station) => ({ key: keyOf(station), open: () => open(station) })),
    ...people.map((person) => ({ key: person.id as string, open: () => openPerson(person) })),
  ];
  const herePerson = people.find(({ id }) => pathname === `/people/${id}`);
  const place = herePerson
    ? herePerson.id
    : seat
      ? seat.key
      : routeThread && `${routeThread.environmentId}:${routeThread.projectId}`;
  const onKey = useStableCallback((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || isCommandPaletteOpen() || isModelPickerOpen())
      return;
    if (isInsideKeybindingCapture(event.target)) return;
    const command = resolveShortcutCommand(event, keybindings, {
      platform: navigator.platform,
      matchCommand: (candidate) =>
        threadTraversalDirectionFromCommand(candidate) !== null ||
        threadJumpIndexFromCommand(candidate) !== null,
      readContext: () => threadShortcutContext(routeRef),
    });
    const direction = threadTraversalDirectionFromCommand(command);
    const jump = threadJumpIndexFromCommand(command ?? "");
    if ((direction === null && jump === null) || blockConfirmationShortcut(event)) return;
    const key =
      direction === null
        ? places[jump!]?.key
        : resolveAdjacentThreadId({
            threadIds: places.map((candidate) => candidate.key),
            currentThreadId: place ?? null,
            direction,
          });
    const target = places.find((candidate) => candidate.key === key);
    if (target === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    target.open();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window key listener held while the rail is shown.
  useEffect(() => {
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onKey]);
  const showJumpHints = useThreadJumpHintsVisible(keybindings, routeRef);
  const jumpLabel = (index: number) => {
    const command = showJumpHints ? threadJumpCommandForIndex(index) : null;
    return command === null ? null : (shortcutLabelForCommand(keybindings, command) ?? null);
  };

  return (
    <nav
      aria-label={gt`Chief of Staff`}
      className="relative flex h-full w-22 flex-col items-center border-e border-sidebar-border text-sidebar-foreground"
    >
      {place === undefined ? null : <span aria-hidden className="crew-rail-marker" />}
      {/* The window buttons sit here on a Mac. */}
      <div className="drag-region h-(--workspace-topbar-height) w-full shrink-0" />
      <ul className="shrink-0">
        {environmentId === null
          ? null
          : seats.map((chief, index) => (
              <RailFace
                key={chief.key}
                member={chief.member}
                name={chief.name}
                state={chief.state}
                active={chief === seat}
                jumpLabel={jumpLabel(index)}
                onOpen={chief.open}
              />
            ))}
      </ul>
      <div className="my-2 h-px w-10 shrink-0 bg-sidebar-border" />
      <ul className="[scrollbar-width:none] flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        {busy.map((station, index) => (
          <RailFace
            key={keyOf(station)}
            jumpLabel={jumpLabel(seats.length + index)}
            member={crew.get(station.project.id)}
            name={station.project.title}
            state={station.state}
            active={place === keyOf(station)}
            onOpen={() => open(station)}
          />
        ))}
        {people.length > 0 && busy.length > 0 ? (
          <li aria-hidden className="mx-auto my-1 h-px w-10 shrink-0 bg-sidebar-border" />
        ) : null}
        {people.map((person, index) => (
          <RailFace
            key={person.id}
            person
            jumpLabel={jumpLabel(seats.length + busy.length + index)}
            member={crewById(person.character)}
            name={person.name}
            state={waitingFrom(person).length > 0 ? "needs" : "asleep"}
            active={place === person.id}
            onOpen={() => openPerson(person)}
          />
        ))}
      </ul>
      <div className="flex shrink-0 flex-col items-center gap-1 py-3">
        <StartPopover stations={quiet} crew={crew} onOpen={open} />
        <RailButton label={gt`Add a person`} onClick={openAddPerson}>
          <UserPlusIcon />
        </RailButton>
        <RailButton
          label={gt`Overview`}
          active={pathname === "/overview"}
          onClick={() => void navigate({ to: "/overview" })}
        >
          <LayoutListIcon />
        </RailButton>
        <RailButton label={gt`Settings`} onClick={() => void navigate({ to: "/settings" })}>
          <SettingsIcon />
        </RailButton>
        <RailButton label={gt`Show the full sidebar`} onClick={toggleSidebar}>
          <PanelLeftOpenIcon />
        </RailButton>
      </div>
    </nav>
  );
}
