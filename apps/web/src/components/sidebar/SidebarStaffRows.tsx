import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ChiefCard } from "@t3tools/contracts/chiefCard";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveStaffInbox } from "@t3tools/client-runtime/state/staff-inbox";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { GraduationCapIcon, InboxIcon, LayoutListIcon, UserPlusIcon } from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { chiefOfShell, useChiefCrew, useChiefs } from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useOpenStaffThread, useSwitchChief } from "~/hooks/useOpenStaffThread";
import { cn } from "~/lib/utils";
import { useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { crewById } from "../overview/crew";
import { CrewFace } from "../overview/CrewSprite";
import { useChiefCards } from "../overview/useChiefCards";
import { useDueRecalls } from "../learn/useLearn";
import { openAddPerson, peopleIn, usePeople, needsUser } from "../people/usePeople";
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

const needingCards = (cards: ReadonlyArray<ChiefCard>, chiefId: ThreadId | undefined) =>
  cards.filter(({ threadId, needs }) => needs !== null && threadId === chiefId).length;

/** Work and personal, say: whose projects and chat the sidebar shows. */
function ChiefSwitch() {
  const gt = useGT();
  const now = useNowMinute();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const { chiefs, active } = useChiefs();
  const threads = useQuietThreadShells();
  const switchChief = useSwitchChief();
  const cards = useChiefCards();
  const waitingFor = (own: ReadonlyArray<EnvironmentThreadShell>) =>
    resolveStaffInbox(own, { now }).focus.length +
    own.reduce((count, { id }) => count + needingCards(cards, id), 0);
  if (chiefs.length < 2) return null;
  return (
    <ul aria-label={gt`Chiefs of Staff`} className="mb-2 grid grid-cols-2 gap-1">
      {chiefs.map((chief) => {
        const member = crewById(chief.crew);
        const waiting =
          chief === active
            ? 0
            : waitingFor(threads.filter((thread) => chiefOfShell(chiefs, thread) === chief));
        return (
          <li key={chief.id} className="min-w-0">
            <button
              type="button"
              aria-pressed={chief === active}
              onClick={() => {
                if (isMobile) setOpenMobile(false);
                switchChief(chief.id);
              }}
              className="group/crew flex h-10 w-full cursor-pointer items-center gap-2 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left text-sm font-medium text-sidebar-muted-foreground outline-none transition-colors duration-150 hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-sidebar-row-active aria-pressed:text-sidebar-foreground"
            >
              {member ? <CrewFace member={member} lit={chief === active} /> : null}
              <span className="min-w-0 flex-1 truncate">{chief.name}</span>
              {waiting > 0 ? (
                <span className="text-xs font-semibold tabular-nums text-warning">
                  <span className="sr-only">
                    <T>Needs you</T>{" "}
                  </span>
                  {waiting}
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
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
  const chiefCrew = useChiefCrew();
  const waiting = resolveStaffInbox(props.threads, { now }).focus.length;
  const cardsWaiting = needingCards(useChiefCards(), chief?.id);
  const fading = useDueRecalls().length;
  const leave = () => {
    if (isMobile) setOpenMobile(false);
  };
  return (
    <>
      <ChiefSwitch />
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
        <StaffRow
          icon={<GraduationCapIcon aria-hidden className="text-sidebar-muted-foreground" />}
          active={pathname.startsWith("/learn")}
          onClick={() => {
            leave();
            void navigate({ to: "/learn" });
          }}
          trailing={
            fading > 0 ? (
              <span className="text-xs tabular-nums text-sidebar-muted-foreground">
                <span className="sr-only">
                  <T>Ideas to go over</T>{" "}
                </span>
                {fading}
              </span>
            ) : null
          }
        >
          <T context="page where the user is taught">Learn</T>
        </StaffRow>
        {people.map((person) => {
          const member = crewById(person.character);
          const unread = needsUser(person).length;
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
            icon={chiefCrew ? <CrewFace member={chiefCrew} /> : null}
            active={
              chief !== undefined &&
              props.routeThreadKey ===
                scopedThreadKey(scopeThreadRef(chief.environmentId, chief.id))
            }
            onClick={() => {
              leave();
              void openStaffThread({ environmentId, existing: chief?.id });
            }}
            trailing={
              cardsWaiting > 0 ? (
                <span className="text-xs font-semibold tabular-nums text-warning">
                  <span className="sr-only">
                    <T>Needs you</T>{" "}
                  </span>
                  {cardsWaiting}
                </span>
              ) : chief ? (
                <StaffThreadMeta thread={chief} />
              ) : null
            }
          >
            <T>Chief of Staff</T>
          </StaffRow>
        )}
      </ul>
    </>
  );
}
