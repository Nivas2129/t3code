import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { ALLY_MESSAGE_MAX_CHARS, type AllyMessage, findAlly } from "@t3tools/contracts/ally";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { ArrowUpIcon, UserMinusIcon } from "lucide-react";
import { type CSSProperties, useRef, useState } from "react";

import { crewById } from "~/components/overview/crew";
import { CrewFace, CrewSprite } from "~/components/overview/CrewSprite";
import { handOver } from "~/components/overview/handOver";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useChiefCrew, useChiefThreads } from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useEnsureStaffThread } from "~/hooks/useOpenStaffThread";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { usePrimarySettings, useUpdatePrimarySettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { buildThreadRouteParams } from "~/threadRoutes";

import { HeldActions } from "./HeldActions";
import { PersonWords } from "./PersonWords";
import {
  openAddPerson,
  peopleIn,
  type Person,
  usePeople,
  usePersonActions,
  waitingFrom,
} from "./usePeople";
import { WaitingActions } from "./WaitingActions";

const GROUP_MS = 5 * 60_000;

export function PersonPage(props: { readonly allyId: string }) {
  const gt = useGT();
  const list = usePeople();
  const person = findAlly(peopleIn(list), props.allyId);
  const member = crewById(person?.character);
  return (
    <SidebarInset
      {...workspaceAreaProps("person", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
        style={{ "--crew": member?.color ?? "var(--foreground)" } as CSSProperties}
      >
        <WorkspacePageHeader electron={isElectron}>
          <WorkspaceBreadcrumb ariaLabel={gt`Person`}>
            <WorkspaceBreadcrumbItem current>
              <span className="flex min-w-0 items-center gap-2">
                {person && member ? <CrewFace member={member} lit className="m-0 size-6" /> : null}
                <h1 className="truncate">{person?.name ?? <T>Person</T>}</h1>
              </span>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {person ? (
            <div className="ms-auto flex items-center gap-2">
              <ChiefTakesMessages />
              <RemovePerson person={person} />
            </div>
          ) : null}
        </WorkspacePageHeader>
        {person ? (
          <Conversation key={props.allyId} person={person} />
        ) : (
          <div className="m-auto flex flex-col items-center gap-4 px-5 text-center">
            <p className="text-sm text-muted-foreground">
              <T>You are not linked with this person.</T>
            </p>
            <Button variant="outline" onClick={openAddPerson}>
              <T>Add a person</T>
            </Button>
          </div>
        )}
      </div>
    </SidebarInset>
  );
}

/** One switch for everyone, where its effect shows. */
function ChiefTakesMessages() {
  const takes = usePrimarySettings((settings) => settings.chiefTakesMessages);
  const update = useUpdatePrimarySettings();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground" />
        }
      >
        <Switch
          checked={takes}
          onCheckedChange={(checked) => update({ chiefTakesMessages: checked })}
        />
        <T>Chief answers what is safe</T>
      </TooltipTrigger>
      <TooltipPopup side="bottom" className="max-w-72">
        <T>
          For everyone you are linked with. Your Chief of Staff may look things up and answer. It
          changes nothing, and leaves the rest to you. Off: you are always asked first.
        </T>
      </TooltipPopup>
    </Tooltip>
  );
}

function RemovePerson({ person }: { readonly person: Person }) {
  const gt = useGT();
  const navigate = useNavigate();
  const { remove } = usePersonActions();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="icon-sm"
        variant="ghost-muted"
        aria-label={gt`Remove ${{ name: person.name }}`}
        title={gt`Remove ${{ name: person.name }}`}
        onClick={() => setOpen(true)}
      >
        <UserMinusIcon />
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>
                Remove <Var>{person.name}</Var>?
              </T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                The link ends for both of you, and this conversation is deleted here. To talk again,
                one of you sends a new invite.
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <AlertDialogClose
              render={<Button variant="destructive" />}
              onClick={() => {
                void navigate({ to: "/overview" });
                void remove({ allyId: person.id });
              }}
            >
              <T>Remove</T>
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

/** A line under a message that says where it stands, when that is worth knowing. */
function Standing(props: { readonly message: AllyMessage; readonly last: boolean }) {
  switch (props.message.state) {
    case "failed":
      return (
        <span className="text-destructive-foreground">
          <T>Too long to send</T>
        </span>
      );
    case "checking":
      return <T>Your Chief of Staff is reading it</T>;
    case "waiting":
      return props.message.note === null ? null : (
        <T>
          Left to you: <Var>{props.message.note}</Var>
        </T>
      );
    case "handed":
      return <T>With your Chief of Staff</T>;
    case "sending":
      return props.last ? <T>Sending</T> : null;
    case "sent":
      return props.last ? <T>Sent, waiting for their app</T> : null;
    case "delivered":
      return props.last ? <T>Delivered</T> : null;
    default:
      return null;
  }
}

function Messages({ person }: { readonly person: Person }) {
  const m = useMessages();
  useNowMinute();
  const theirs = crewById(person.character);
  const mine = crewById(usePeople().self?.character);
  const lastOut = person.messages.findLast(
    ({ direction, state }) => direction === "out" && state !== "held",
  );
  return (
    <ol className="flex flex-col">
      {person.messages.map((message, index) => {
        const previous = person.messages[index - 1];
        const mineSide = message.direction === "out";
        // One face and name for what the same voice says in a row.
        const goesOn =
          previous !== undefined &&
          previous.direction === message.direction &&
          previous.author === message.author &&
          Date.parse(message.createdAt) - Date.parse(previous.createdAt) < GROUP_MS;
        const byChief = message.author === "chief";
        const face = mineSide ? mine : theirs;
        return (
          <li
            key={message.id}
            className={cn(
              "flex max-w-[85%] flex-col gap-1 motion-safe:animate-step-in",
              goesOn ? "mt-1" : "mt-5 first:mt-0",
              mineSide ? "items-end self-end" : "items-start self-start",
            )}
          >
            {goesOn ? null : (
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {byChief && face ? <CrewFace member={face} lit className="m-0 size-5" /> : null}
                <span className="font-medium text-foreground">
                  {mineSide ? (
                    byChief ? (
                      <T>Your Chief of Staff</T>
                    ) : (
                      <T context="author of the user's own message">You</T>
                    )
                  ) : byChief ? (
                    <T>
                      <Var>{person.name}</Var>'s Chief of Staff
                    </T>
                  ) : (
                    person.name
                  )}
                </span>
                <time dateTime={message.createdAt}>
                  {formatRelativeTimeLabel(message.createdAt, m)}
                </time>
              </span>
            )}
            <div
              className={cn(
                "min-w-0 max-w-full rounded-2xl px-3.5 py-2",
                mineSide
                  ? "rounded-tr-md bg-message text-message-foreground"
                  : "rounded-tl-md border border-border bg-card text-card-foreground",
                message.state === "held" &&
                  "border border-dashed border-muted-foreground/60 bg-transparent text-foreground",
              )}
            >
              <PersonWords
                text={message.text}
                {...(mineSide && message.state !== "held"
                  ? { className: "text-message-foreground" }
                  : {})}
              />
            </div>
            {message.state === "held" ? <HeldActions person={person} message={message} /> : null}
            <span
              role={message === lastOut ? "status" : undefined}
              className="px-1 text-xs text-muted-foreground empty:hidden"
            >
              <Standing message={message} last={message === lastOut} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Conversation({ person }: { readonly person: Person }) {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const threads = useChiefThreads();
  const chiefCrew = useChiefCrew();
  const chief = threads.find(
    (thread) =>
      thread.source.staffRole === "chief" &&
      thread.archivedAt === null &&
      thread.environmentId === environmentId,
  );
  const ensureStaff = useEnsureStaffThread();
  const sendToThread = useSendThreadMessage();
  const { send } = usePersonActions();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const member = crewById(person.character);
  const waiting = waitingFrom(person);
  const connected = person.status === "connected";
  const text = draft.trim();
  const ready = connected && !busy && text !== "";

  const write = async () => {
    if (!ready) return;
    setBusy(true);
    const sent = await send({ allyId: person.id, text });
    setBusy(false);
    if (sent === null) return;
    setDraft("");
    setAsked(false);
    field.current?.focus();
  };
  const askChief = async () => {
    if (!ready || environmentId === null) return;
    setBusy(true);
    const threadId = await ensureStaff({ environmentId, existing: chief?.id });
    const sent =
      threadId !== null &&
      // Read by the chief, so it is the same in every language.
      (await sendToThread(
        scopeThreadRef(environmentId, threadId),
        `Take this up with ${person.name}: ${text}`,
      ));
    setBusy(false);
    if (!sent) return;
    void handOver(text, field.current, bar.current?.querySelector("[data-chief] .crew-face"));
    setDraft("");
    setAsked(true);
  };

  return (
    <>
      {/* Reversed, so it opens at the newest message and stays there as more come in. */}
      <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="mx-auto mb-auto w-full max-w-3xl px-5 pt-8 pb-6 not-has-[li]:my-auto">
          {person.messages.length === 0 ? (
            <div className="flex flex-col items-center text-center">
              <CrewSprite
                member={member}
                pose={connected ? "done" : "asleep"}
                className="size-28"
              />
              <h2 className="mt-4 text-2xl font-semibold tracking-tight text-balance">
                {person.status === "joining" ? (
                  <T>
                    Waiting for <Var>{person.name}</Var>
                  </T>
                ) : person.status === "ended" ? (
                  <T>
                    Not linked with <Var>{person.name}</Var>
                  </T>
                ) : (
                  <T>
                    Say something to <Var>{person.name}</Var>
                  </T>
                )}
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-balance text-muted-foreground">
                {person.status === "joining" ? (
                  <T>Their app answers when it is next open.</T>
                ) : person.status === "ended" ? null : (
                  <T>
                    Write to them yourself, or give your Chief of Staff the question and it brings
                    back the answer.
                  </T>
                )}
              </p>
            </div>
          ) : (
            <Messages person={person} />
          )}
          {waiting.length > 0 ? (
            <div className="mt-3 motion-safe:animate-step-in">
              <WaitingActions person={person} onReply={() => field.current?.focus()} />
            </div>
          ) : null}
        </div>
      </div>
      <div className="scrollbar-gutter-both overflow-visible bg-background pb-5">
        <div ref={bar} className="mx-auto w-full max-w-3xl px-5">
          {person.error !== null && person.status !== "ended" ? (
            <p role="status" className="mb-2 text-xs text-warning-foreground">
              {person.error === "relay_down" ? (
                <T>The mail address does not answer. Messages go out when it is back.</T>
              ) : person.error === "mailbox_full" ? (
                <T>
                  <Var>{person.name}</Var> has a full mailbox. Messages go out once they have read
                  some.
                </T>
              ) : (
                <T>
                  <Var>{person.name}</Var>'s app has been off for more than two weeks. Messages go
                  out when it is back.
                </T>
              )}
            </p>
          ) : null}
          {asked && chief !== undefined ? (
            <p
              role="status"
              className="mb-2 text-xs text-muted-foreground motion-safe:animate-step-in"
            >
              <T>Your Chief of Staff has it.</T>{" "}
              <Link
                to="/$environmentId/$threadId"
                params={buildThreadRouteParams(scopeThreadRef(chief.environmentId, chief.id))}
                className="rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <T>See what it does</T>
              </Link>
            </p>
          ) : null}
          {person.status === "ended" ? (
            <p className="rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
              {person.connectedAt === null ? (
                <T>
                  This invite was used, taken back or has run out. Ask <Var>{person.name}</Var> for
                  a new one.
                </T>
              ) : (
                <T>
                  <Var>{person.name}</Var> ended the link. To talk again, one of you sends a new
                  invite.
                </T>
              )}
            </p>
          ) : (
            <form
              className="crew-desk rounded-2xl border border-border bg-card shadow-xs/5"
              onSubmit={(event) => {
                event.preventDefault();
                void write();
              }}
            >
              <div className="px-1.5 pt-2 text-base sm:text-sm">
                <Textarea
                  unstyled
                  rows={1}
                  ref={field}
                  className="block [&_textarea]:resize-none"
                  aria-label={gt`Message to ${{ name: person.name }}`}
                  placeholder={
                    connected
                      ? gt`Write to ${{ name: person.name }}`
                      : gt`You can write once they have joined`
                  }
                  disabled={!connected}
                  maxLength={ALLY_MESSAGE_MAX_CHARS}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing)
                      return;
                    event.preventDefault();
                    void (event.metaKey || event.ctrlKey ? askChief() : write());
                  }}
                />
              </div>
              <div className="flex items-center gap-1.5 p-2">
                <span data-chief className="group/crew">
                  <Button
                    type="button"
                    size="sm-pill"
                    variant="ghost-muted"
                    disabled={!ready}
                    title={gt`Your Chief of Staff writes to them and reports back (⌘ Enter)`}
                    onClick={() => void askChief()}
                  >
                    {chiefCrew ? <CrewFace member={chiefCrew} className="size-5" /> : null}
                    <T>Have my Chief ask</T>
                  </Button>
                </span>
                <button
                  type="submit"
                  aria-label={gt`Send`}
                  disabled={!ready}
                  className="crew-send ms-auto flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground disabled:cursor-default [&_svg]:size-4"
                >
                  <ArrowUpIcon />
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
