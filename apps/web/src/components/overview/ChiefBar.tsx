import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import {
  BUILT_IN_PLAYS,
  type BuiltInPlay,
  nextPlaySlot,
  pullRequestLinkIn,
  startPlay,
} from "@t3tools/client-runtime/plays";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PromptHabit } from "@t3tools/contracts/project";
import type { Play } from "@t3tools/contracts/settings";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowUpIcon,
  AtSignIcon,
  CompassIcon,
  type LucideIcon,
  PlayIcon,
  RocketIcon,
  ScanSearchIcon,
  ListIcon,
  ShipIcon,
  PaintbrushIcon,
  XIcon,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { Textarea } from "~/components/ui/textarea";
import { useChiefCrew } from "~/hooks/useChiefs";
import {
  useEnsureStaffThread,
  useOpenStaffThread,
  useOpenThreadWithoutLead,
} from "~/hooks/useOpenStaffThread";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { plainReply, saidThisRun, useRunReply } from "~/hooks/useRunReply";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { useEnvironmentThread } from "~/state/threads";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

import type { CrewMember, CrewPose } from "./crew";
import { CrewFace, CrewSprite } from "./CrewSprite";
import { handOver, perkUp } from "./handOver";
import { PlaysDialog } from "./PlaysDialog";
import { type ReplyChip, ReplyChips } from "./ReplyChips";
import { useOpenQuestion } from "./useOpenQuestion";

const ONE_ROW =
  "-m-1 flex h-10 min-w-0 items-start gap-x-1 gap-y-3 overflow-x-auto p-1 scrollbar-none *:shrink-0 sm:h-9 sm:flex-wrap sm:overflow-hidden";

export const PLAY_ICON = {
  "review-loop": ScanSearchIcon,
  ship: ShipIcon,
  polish: PaintbrushIcon,
  "run-app": RocketIcon,
  "whats-next": CompassIcon,
} satisfies Record<BuiltInPlay["id"], LucideIcon>;

export function chiefPose(chief: EnvironmentThreadShell | undefined, sending: boolean): CrewPose {
  if (sending) return "working";
  if (chief === undefined) return "idle";
  switch (resolveThreadListRowStatus(chief)) {
    case "working":
    case "preparing":
    case "waiting":
      return "working";
    case "approval":
    case "input":
    case "action":
    case "request":
    case "failed":
    case "limited":
      return "needs";
    default:
      return "idle";
  }
}

/** Someone who came to the bar to report on a thread, or to take a job for their project. */
export interface Speaker {
  readonly hopId: string;
  readonly project: EnvironmentProject;
  readonly member: CrewMember | undefined;
  readonly thread: EnvironmentThreadShell | undefined;
}

/** What a thread at work says right now. */
function LiveWords({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const detail = Option.getOrNull(useEnvironmentThread(thread.environmentId, thread.id).data);
  const text = plainReply(saidThisRun(detail, thread)?.trim().split(/\n+/).at(-1) ?? "");
  return (
    <span key={text} className="line-clamp-2 motion-safe:animate-step-in" dir={textDirection(text)}>
      {text === "" ? <T>On it. I'll come back when there is something to tell you.</T> : text}
    </span>
  );
}

/** The whole answer, read without leaving the page. */
function Report(props: {
  readonly title: string;
  readonly thread: EnvironmentThreadShell | undefined;
  readonly cwd: string | undefined;
  /** What it waits for, said before anything else. */
  readonly question: string | null;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  useNowMinute();
  const { thread } = props;
  const reply = useRunReply(thread);
  const detail = Option.getOrNull(
    useEnvironmentThread(thread?.environmentId ?? null, thread?.id ?? null).data,
  );
  const text = reply ?? (thread === undefined ? undefined : saidThisRun(detail, thread)) ?? "";
  const at =
    props.question === null
      ? (thread?.latestRun?.completedAt ?? thread?.latestRun?.startedAt)
      : undefined;
  return (
    <section
      aria-label={props.title}
      className="mb-3 min-w-0 flex-1 rounded-2xl rounded-bl-sm border border-border bg-card shadow-lg/5 crew-speak"
    >
      <div className="flex min-w-0 items-center gap-2 py-1.5 ps-3.5 pe-1.5">
        <h2 className="min-w-0 truncate text-sm font-semibold" dir={textDirection(props.title)}>
          <button
            type="button"
            onClick={props.onOpen}
            className="cursor-pointer rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {props.title}
          </button>
        </h2>
        {at == null ? null : (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {formatCompactRelativeTime(at, m)}
          </span>
        )}
        <span className="ms-auto flex shrink-0 items-center gap-0.5">
          <span className="hidden sm:block">
            <Button size="xs" variant="ghost-muted" onClick={props.onOpen}>
              <T>Open thread</T>
            </Button>
          </span>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Close`}
            onClick={props.onClose}
          >
            <XIcon />
          </Button>
        </span>
      </div>
      <div className="max-h-[40vh] min-w-0 overflow-y-auto px-3.5 pb-3 text-sm">
        {props.question !== null ? (
          <p className="font-medium wrap-anywhere" dir={textDirection(props.question)}>
            {props.question}
          </p>
        ) : text !== "" ? (
          <ChatMarkdown
            text={text}
            cwd={thread?.worktreePath ?? props.cwd}
            threadRef={thread && scopeThreadRef(thread.environmentId, thread.id)}
            environmentId={thread?.environmentId}
          />
        ) : thread?.latestRun == null ? (
          <T>Nothing going on here. What should I do?</T>
        ) : (
          <T>Getting started</T>
        )}
      </div>
    </section>
  );
}

/** The one place to type: the chief stands on it, says where things are, and takes the next job. */
export function ChiefBar(props: {
  readonly environmentId: EnvironmentId;
  readonly chief: EnvironmentThreadShell | undefined;
  readonly plays: ReadonlyArray<Play>;
  readonly ideas: ReadonlyArray<PromptHabit>;
  readonly onPlaysChange: (plays: ReadonlyArray<Play>) => void;
  readonly replies: ReadonlyArray<ReplyChip>;
  /** Takes the chief's place at the bar; what is typed goes to them. */
  readonly speaker: Speaker | null;
  /** Everyone who can be called over with "@". */
  readonly people: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly member: CrewMember | undefined;
    readonly onCall: () => void;
  }>;
  readonly onDismiss: (hopId: string) => void;
  readonly fieldRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const gt = useGT();
  const m = useMessages();
  const { chief, environmentId, fieldRef, speaker } = props;
  const [text, setText] = useLocalStorage("t3code:overview-draft", "", Schema.String);
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [managing, setManaging] = useState(false);
  const ensureStaff = useEnsureStaffThread();
  const chiefCrew = useChiefCrew();
  const openStaff = useOpenStaffThread();
  const openWithoutLead = useOpenThreadWithoutLead();
  const navigate = useNavigate();
  const sendMessage = useSendThreadMessage();
  const stage = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const character = () => stage.current?.querySelector(".crew-sprite");
  const pose = chiefPose(chief, sending);
  const slot = nextPlaySlot(text);
  const pullRequest = pullRequestLinkIn(text);

  const selectSlot = (value: string, from = 0) => {
    const target = nextPlaySlot(value, from);
    const element = fieldRef.current;
    if (element === null) return false;
    element.focus();
    if (target === null) return false;
    element.setSelectionRange(target.start, target.end);
    return true;
  };
  const fill = (prompt: string) => {
    const next = startPlay(
      speaker === null ? prompt : prompt.replace("{project}", () => speaker.project.title),
      text,
    );
    // The selection below needs the new text in the field.
    flushSync(() => setText(next));
    if (!selectSlot(next)) fieldRef.current?.setSelectionRange(next.length, next.length);
  };
  // With nobody else at the bar, the chief speaks for itself.
  const asker = speaker === null ? chief : speaker.thread;
  const question = useOpenQuestion(asker);
  const target =
    speaker === null
      ? { environmentId, existing: chief?.id }
      : {
          environmentId: speaker.project.environmentId,
          projectId: speaker.project.id,
          existing: speaker.thread?.id,
        };
  const close = () => {
    setReading(false);
    if (speaker !== null) props.onDismiss(speaker.hopId);
  };
  const send = async (message: string, how: "option" | "words") => {
    if (question.waiting) return question.answer(message, how);
    if (await openWithoutLead(target, message)) return true;
    const threadId = await ensureStaff(target);
    return (
      threadId !== null &&
      (await sendMessage(scopeThreadRef(target.environmentId, threadId), message))
    );
  };
  const deliver = async (
    message: string,
    from: HTMLElement | null,
    how: "option" | "words" = "words",
  ) => {
    setSending(true);
    const [sent] = await Promise.all([send(message, how), handOver(message, from, character())]);
    setSending(false);
    if (sent) close();
    return sent;
  };
  const submit = async () => {
    const message = text.trim();
    if (message === "" || sending) return;
    if (slot !== null) {
      selectSlot(text);
      return;
    }
    // Several questions or an approval take more than a line.
    if (question.waiting && !question.takesWords && asker !== undefined) {
      void navigate({ to: "/inbox", search: { thread: asker.id } });
      return;
    }
    setText("");
    // What was typed since stays.
    if (!(await deliver(message, fieldRef.current)))
      setText((current) => (current === "" ? message : current));
  };

  const asked = /^@(\S*)$/u.exec(text)?.[1]?.toLowerCase();
  const found =
    asked === undefined
      ? null
      : props.people.filter(
          ({ title, member }) =>
            title.toLowerCase().includes(asked) || member?.name.toLowerCase().includes(asked),
        );
  const callOver = (person: (typeof props.people)[number]) => {
    setText("");
    person.onCall();
  };

  const member = speaker === null ? chiefCrew : speaker.member;
  const reply = plainReply(useRunReply(chief) ?? "");
  const waitsFor = question.waiting ? (question.text ?? gt`Waiting for your go-ahead`) : null;
  const said =
    waitsFor ??
    (chief !== undefined && resolveThreadListRowStatus(chief) === "failed"
      ? (chief.runtime?.lastError ?? reply)
      : reply);
  const finished = speaker?.thread?.latestRun?.completedAt != null;
  // A pasted pull request narrows the row to what can be done with it.
  const builtIn = BUILT_IN_PLAYS.filter((play) => pullRequest === null || play.takesPullRequest);
  const own = pullRequest === null ? props.plays : [];

  return (
    <div className="scrollbar-gutter-both relative z-10 overflow-visible bg-background pb-5">
      <div className="mx-auto w-full max-w-4xl px-5">
        {/* The page scrolls out of sight behind the chief. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-full h-40 bg-linear-to-t from-background from-65% to-transparent" />
        <div
          ref={stage}
          className="pointer-events-none relative z-10 -mt-28 flex h-28 items-end gap-3 *:pointer-events-auto"
        >
          {speaker === null ? (
            <button
              type="button"
              aria-label={gt`Open the Chief of Staff thread`}
              onClick={() => void openStaff({ environmentId, existing: chief?.id })}
              className="group/crew relative z-10 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <CrewSprite member={chiefCrew} pose={pose} className="size-24 sm:size-28" />
            </button>
          ) : (
            <span className="relative z-10">
              <CrewSprite
                member={speaker.member}
                pose={
                  question.waiting && !sending
                    ? "needs"
                    : sending || !(finished || speaker.thread?.latestRun == null)
                      ? "working"
                      : "idle"
                }
                hopId={speaker.hopId}
                className="size-24 sm:size-28"
              />
            </span>
          )}
          {speaker !== null || (reading && chief !== undefined) ? (
            <Report
              key={speaker?.thread?.id ?? speaker?.hopId ?? "chief"}
              title={speaker?.project.title ?? gt`Chief of Staff`}
              thread={speaker === null ? chief : speaker.thread}
              cwd={speaker?.project.workspaceRoot}
              question={waitsFor}
              onOpen={() => void openStaff(target)}
              onClose={close}
            />
          ) : (
            <button
              type="button"
              onClick={() => (chief === undefined ? fieldRef.current?.focus() : setReading(true))}
              className="crew-speak mb-3 min-w-0 max-w-xl cursor-pointer rounded-2xl rounded-bl-sm border border-border bg-card px-3.5 py-2 text-start text-sm wrap-anywhere outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {pose === "working" && chief !== undefined ? (
                <LiveWords thread={chief} />
              ) : (
                <span
                  key={said}
                  className="line-clamp-2 motion-safe:animate-step-in"
                  dir={textDirection(said)}
                >
                  {said === "" ? (
                    <T>Tell me what you want done. I'll put the right project on it.</T>
                  ) : (
                    said
                  )}
                </span>
              )}
            </button>
          )}
        </div>
        <form
          className="crew-desk relative rounded-2xl border border-border bg-card shadow-xs/5"
          style={{ "--crew": member?.color ?? "var(--primary)" } as React.CSSProperties}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <span
            key={member?.id}
            aria-hidden
            className="crew-desk-light pointer-events-none absolute -inset-px rounded-[inherit]"
          />
          <span
            className="relative block px-1.5 pt-2 text-base sm:text-sm [&_textarea]:resize-none"
            ref={(node) => {
              fieldRef.current = node?.querySelector("textarea") ?? null;
            }}
          >
            <Textarea
              unstyled
              rows={1}
              aria-label={
                speaker === null
                  ? gt`Message your Chief of Staff`
                  : gt`Message ${{ project: speaker.project.title }}`
              }
              placeholder={
                speaker === null
                  ? question.waiting
                    ? gt`Answer ${{ project: gt`Chief of Staff` }}`
                    : gt`What should get done?`
                  : question.waiting
                    ? gt`Answer ${{ project: speaker.project.title }}`
                    : gt`Tell ${{ project: speaker.project.title }} what's next`
              }
              value={text}
              onChange={(event) => {
                if (text === "") perkUp(character());
                setText(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Escape") {
                  if (slot !== null || found !== null) setText("");
                  else if (speaker !== null || reading) close();
                  else return;
                  event.preventDefault();
                } else if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (found?.[0] !== undefined) callOver(found[0]);
                  else void submit();
                } else if (
                  event.key === "Tab" &&
                  !event.shiftKey &&
                  slot !== null &&
                  selectSlot(text, event.currentTarget.selectionEnd)
                ) {
                  event.preventDefault();
                }
              }}
            />
          </span>
          <div ref={row} className="relative flex items-center gap-1.5 p-2">
            {found !== null ? (
              <div
                role="group"
                aria-label={gt`Call someone over`}
                className={cn(ONE_ROW, "crew-deal")}
              >
                {found.length === 0 ? (
                  <p className="self-center px-1.5 text-xs text-muted-foreground">
                    <T>Nobody by that name</T>
                  </p>
                ) : (
                  found.map((person, index) => (
                    <span key={person.id} className="group/crew">
                      <Button
                        size="sm-pill"
                        variant={index === 0 ? "secondary" : "ghost"}
                        onClick={() => callOver(person)}
                      >
                        {person.member === undefined ? null : <CrewFace member={person.member} />}
                        {person.title}
                        {index === 0 ? <Kbd>↵</Kbd> : null}
                      </Button>
                    </span>
                  ))
                )}
              </div>
            ) : slot !== null ? (
              <>
                <p className="ps-1.5 text-xs text-muted-foreground">
                  <T>
                    Fill in <Var>{slot.name}</Var>, then press Enter to send.
                  </T>
                </p>
                <Button size="sm-pill" variant="ghost-muted" onClick={() => setText("")}>
                  <T>Cancel</T>
                  <Kbd>
                    <T>Esc</T>
                  </Kbd>
                </Button>
              </>
            ) : asker !== undefined &&
              question.waiting &&
              (speaker !== null || question.options.length > 0) ? (
              <div className="-m-1 min-w-0 overflow-x-auto mask-r-from-95% p-1 pe-4 scrollbar-none">
                <ReplyChips
                  key={asker.id}
                  compact="bar"
                  replies={question.options}
                  threadTitle={speaker?.project.title ?? gt`Chief of Staff`}
                  onSend={(reply) => void deliver(reply, row.current, "option")}
                />
              </div>
            ) : speaker?.thread !== undefined && finished ? (
              <div className="-m-1 min-w-0 overflow-x-auto mask-r-from-95% p-1 pe-4 scrollbar-none">
                <ReplyChips
                  key={speaker.thread.id}
                  compact="bar"
                  replies={props.replies}
                  threadTitle={speaker.project.title}
                  onSend={(reply) => void deliver(reply, row.current)}
                />
              </div>
            ) : (
              <>
                <Button
                  size="icon-sm-pill"
                  variant="ghost-muted"
                  aria-label={gt`Call someone over`}
                  title={gt`Call someone over`}
                  onClick={() => {
                    fieldRef.current?.focus();
                    setText("@");
                  }}
                >
                  <AtSignIcon />
                </Button>
                {/* As many as fit in one row; the rest wait behind Plays. */}
                <div className={ONE_ROW}>
                  {own.map((play) => (
                    <Button
                      key={play.id}
                      size="sm-pill"
                      variant="ghost-muted"
                      title={play.prompt}
                      onClick={() => fill(play.prompt)}
                    >
                      <PlayIcon />
                      {play.title}
                    </Button>
                  ))}
                  {builtIn.map((play) => {
                    const Icon = PLAY_ICON[play.id];
                    return (
                      <Button
                        key={play.id}
                        size="sm-pill"
                        variant="ghost-muted"
                        title={play.prompt}
                        onClick={() => fill(play.prompt)}
                      >
                        <Icon />
                        {m(play.title)}
                      </Button>
                    );
                  })}
                </div>
                <Button size="sm-pill" variant="ghost-muted" onClick={() => setManaging(true)}>
                  <ListIcon />
                  {props.ideas.length > 0 ? (
                    <T>
                      Plays, <Var>{props.ideas.length}</Var> to save
                    </T>
                  ) : (
                    <T>Plays</T>
                  )}
                </Button>
              </>
            )}
            <button
              type="submit"
              aria-label={
                speaker === null
                  ? gt`Send to your Chief of Staff`
                  : gt`Send to ${{ project: speaker.project.title }}`
              }
              disabled={text.trim() === "" || found !== null || sending}
              className="crew-send ms-auto flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground disabled:cursor-default [&_svg]:size-4"
            >
              <ArrowUpIcon />
            </button>
          </div>
        </form>
      </div>
      {managing ? (
        <PlaysDialog
          environmentId={environmentId}
          plays={props.plays}
          ideas={props.ideas}
          onChange={props.onPlaysChange}
          onUse={(prompt) => {
            setManaging(false);
            fill(prompt);
          }}
          onClose={() => setManaging(false)}
        />
      ) : null}
    </div>
  );
}
