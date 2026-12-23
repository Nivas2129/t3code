import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveStaffInbox } from "@t3tools/client-runtime/state/staff-inbox";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { InboxIcon, LayoutListIcon, UserPlusIcon } from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { useNowMinute } from "~/hooks/useNowMinute";
import { useOpenStaffThread } from "~/hooks/useOpenStaffThread";
import { cn } from "~/lib/utils";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { CHIEF_CREW, crewById } from "../overview/crew";
import { CrewFace } from "../overview/CrewSprite";
import { openAddPerson, peopleIn, usePeople, waitingFrom } from "../people/usePeople";
import { useSidebarMobile } from "../ui/sidebar";

const STATUS_DOT = {
  attention: { className: "bg-warning", label: msg("Needs you") },
  failed: { className: "bg-error", label: msg("Failed") },
  working: { className: "bg-info", label: msg("Working") },
} as const;

function staffDot(thread: EnvironmentThreadShell) {
  switch (resolveThreadListRowStatus(thread)) {
    case "approval":
    case "input":
    case "action":
    case "request":
      return STATUS_DOT.attention;
    case "failed":
    case "limited":
      return STATUS_DOT.failed;
    case "working":
    case "preparing":
      return STATUS_DOT.working;
    default:
      return null;
  }
}

/** The status dot and last activity of the chief or a lead, at the end of its row. */
export function StaffThreadMeta({ thread }: { thread: EnvironmentThreadShell }) {
  const m = useMessages();
  useNowMinute();
  const dot = staffDot(thread);
  const at = thread.latestRun?.completedAt ?? thread.latestUserMessageAt;
  return (
    <>
      {dot ? (
        <span className={cn("size-1.5 shrink-0 rounded-full", dot.className)}>
          <span className="sr-only">{m(dot.label)}</span>
        </span>
      ) : null}
      {at === null ? null : (
        <span className="shrink-0 text-xs tabular-nums text-sidebar-muted-foreground">
          {formatCompactRelativeTime(at, m)}
        </span>
      )}
    </>
  );
}

function StaffRow(props: {
  readonly icon: ReactNode;
  readonly children: ReactNode;
  readonly trailing: ReactNode;
  readonly active: boolean;
  readonly onClick: () => void;
}) {
  return (
    <li className="list-none">
      <button
        type="button"
        aria-current={props.active ? "page" : undefined}
        onClick={props.onClick}
        className="group/crew flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left text-sm font-medium text-sidebar-foreground outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:bg-sidebar-row-active [&_svg]:size-4 [&_svg]:shrink-0"
      >
        {props.icon}
        <span className="min-w-0 flex-1 truncate">{props.children}</span>
        {props.trailing}
      </button>
    </li>
  );
}

/** Overview, Inbox, other people and the Chief of Staff, whose project leads follow below. */
export function SidebarStaffRows(props: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly routeThreadKey: string | null;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const now = useNowMinute();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const openStaffThread = useOpenStaffThread();
  const pathname = useLocation({ select: (location) => location.pathname });
  const onInbox = pathname === "/inbox";
  const people = peopleIn(usePeople());
  const onOverview = pathname === "/overview";
  const chief = props.threads.find(
    (thread) =>
      thread.source.staffRole === "chief" &&
      thread.archivedAt === null &&
      (primaryEnvironmentId === null || thread.environmentId === primaryEnvironmentId),
  );
  const environmentId = chief?.environmentId ?? primaryEnvironmentId;
  const waiting = resolveStaffInbox(props.threads, { now }).focus.length;
  const leave = () => {
    if (isMobile) setOpenMobile(false);
  };
  return (
    <ul aria-label={gt`Chief of Staff`} className="mb-1 flex flex-col gap-px">
      <StaffRow
        icon={<LayoutListIcon aria-hidden className="text-sidebar-muted-foreground" />}
        active={onOverview}
        onClick={() => {
          leave();
          void navigate({ to: "/overview" });
        }}
        trailing={null}
      >
        <T>Overview</T>
      </StaffRow>
      <StaffRow
        icon={<InboxIcon aria-hidden className="text-sidebar-muted-foreground" />}
        active={onInbox}
        onClick={() => {
          leave();
          void navigate({ to: "/inbox" });
        }}
        trailing={
          waiting > 0 ? (
            <span className="text-xs font-semibold tabular-nums text-warning">{waiting}</span>
          ) : null
        }
      >
        <T>Inbox</T>
      </StaffRow>
      {people.map((person) => {
        const member = crewById(person.character);
        const unread = waitingFrom(person).length;
        return (
          <StaffRow
            key={person.id}
            icon={member ? <CrewFace member={member} lit /> : null}
            active={pathname === `/people/${person.id}`}
            onClick={() => {
              leave();
              void navigate({ to: "/people/$allyId", params: { allyId: person.id } });
            }}
            trailing={
              unread > 0 ? (
                <span className="text-xs font-semibold tabular-nums text-warning">{unread}</span>
              ) : null
            }
          >
            {person.name}
          </StaffRow>
        );
      })}
      <StaffRow
        icon={<UserPlusIcon aria-hidden className="text-sidebar-muted-foreground" />}
        active={false}
        onClick={() => {
          leave();
          openAddPerson();
        }}
        trailing={null}
      >
        <T>Add a person</T>
      </StaffRow>
      {environmentId === null ? null : (
        <StaffRow
          icon={CHIEF_CREW ? <CrewFace member={CHIEF_CREW} /> : null}
          active={
            chief !== undefined &&
            props.routeThreadKey === scopedThreadKey(scopeThreadRef(chief.environmentId, chief.id))
          }
          onClick={() => {
            leave();
            void openStaffThread({ environmentId, existing: chief?.id });
          }}
          trailing={chief ? <StaffThreadMeta thread={chief} /> : null}
        >
          <T>Chief of Staff</T>
        </StaffRow>
      )}
    </ul>
  );
}
