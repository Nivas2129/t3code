import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import {
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { StaffInboxEntry, StaffInboxReason } from "@t3tools/client-runtime/state/staff-inbox";
import { canSnooze } from "@t3tools/client-runtime/state/thread-settled";
import {
  derivePendingThreadRequests,
  type ThreadUserInputQuestion,
} from "@t3tools/client-runtime/state/thread-requests";
import { useNavigate } from "@tanstack/react-router";
import { CheckIcon, ClockIcon } from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import * as Option from "effect/Option";
import { type ReactNode, useEffect, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { ChildApproval, ChildThreadApprovals } from "~/components/chat/ChildThreadApprovals";
import { CrewFace } from "~/components/overview/CrewSprite";
import { ReplyChips } from "~/components/overview/ReplyChips";
import { useOpenQuestion } from "~/components/overview/useOpenQuestion";
import { ProjectFavicon } from "~/components/ProjectFavicon";
import { resolveSnoozePresets, type SnoozePreset } from "~/components/Sidebar.snooze";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { Menu, MenuItem, MenuItemDetail, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useChiefCrew } from "~/hooks/useChiefs";
import { plainReply } from "~/hooks/useRunReply";
import { useClientSettings } from "~/hooks/useSettings";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { useMarkThreadVisited, useThreadActions } from "~/hooks/useThreadActions";
import { threadEnvironment, useEnvironmentThread } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";

import { RECOMMENDED } from "./inboxQuestion";
import { isPlainShortcut } from "./inboxShortcuts";

export const INBOX_REASON = {
  question: { label: msg("Needs you"), variant: "warning" },
  approval: { label: msg("Needs approval"), variant: "warning" },
  action: { label: msg("Needs you"), variant: "warning" },
  failed: { label: msg("Stopped"), variant: "error" },
  done: { label: msg("Finished"), variant: "success" },
} as const satisfies Record<StaffInboxReason, unknown>;

export function InboxThreadIcon(props: {
  readonly entry: Pick<StaffInboxEntry, "thread">;
  readonly project: EnvironmentProject | undefined;
}) {
  const chiefCrew = useChiefCrew();
  if (props.entry.thread.source.staffRole === "chief" || props.project === undefined)
    return chiefCrew ? <CrewFace member={chiefCrew} lit /> : null;
  return <ProjectFavicon project={props.project} className="size-4 shrink-0" />;
}

function Question(props: {
  readonly question: ThreadUserInputQuestion;
  readonly draft: PendingUserInputDraftAnswer | undefined;
  readonly disabled: boolean;
  /** The text above the card's answers already asks it. */
  readonly asked: boolean;
  /** The options answer to the number keys. */
  readonly numbered: boolean;
  readonly onChange: (draft: PendingUserInputDraftAnswer) => void;
}) {
  const gt = useGT();
  const { question, draft } = props;
  return (
    <fieldset disabled={props.disabled} className="flex min-w-0 flex-col gap-3">
      <legend
        className={props.asked ? "sr-only" : "mb-3 text-sm font-medium wrap-anywhere"}
        dir={textDirection(question.question)}
      >
        {question.question}
      </legend>
      {question.options.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {question.options.map((option, index) => {
            const value = option.value ?? option.label;
            const selected = isPendingUserInputOptionSelected(question, draft, value);
            return (
              <Button
                key={value}
                size="multiline"
                variant={selected ? "default" : "outline"}
                aria-pressed={selected}
                title={option.description}
                onClick={() =>
                  props.onChange(togglePendingUserInputOptionSelection(question, draft, value))
                }
              >
                {selected ? (
                  <CheckIcon />
                ) : props.numbered && index < 9 ? (
                  <Kbd>{index + 1}</Kbd>
                ) : null}
                <span className="text-start">{option.label.replace(RECOMMENDED, "")}</span>
                {RECOMMENDED.test(option.label) ? (
                  <span className="text-xs font-normal opacity-70">
                    <T>Recommended</T>
                  </span>
                ) : null}
              </Button>
            );
          })}
        </div>
      ) : null}
      {question.allowCustomAnswer === false ? null : (
        <Textarea
          rows={1}
          aria-label={gt`Your answer`}
          placeholder={
            question.options.length > 0 ? gt`Or answer in your own words` : gt`Type your answer`
          }
          value={draft?.customAnswer ?? ""}
          onChange={(event) =>
            props.onChange(setPendingUserInputCustomAnswer(question, draft, event.target.value))
          }
        />
      )}
    </fieldset>
  );
}

function LaterMenu(props: { readonly entry: StaffInboxEntry; readonly now: string }) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { snoozeThread } = useThreadActions();
  const [presets, setPresets] = useState<ReadonlyArray<SnoozePreset>>([]);
  const { thread } = props.entry;
  if (!canSnooze(thread, { now: props.now })) return null;
  return (
    <Menu
      onOpenChange={(open) => {
        if (open)
          setPresets(resolveSnoozePresets(new Date(), timestampFormat, thread.environmentId, m));
      }}
    >
      <MenuTrigger render={<Button variant="ghost" />}>
        <ClockIcon />
        <T>Later</T>
      </MenuTrigger>
      <MenuPopup align="end" aria-label={gt`Come back to this later`}>
        {presets.map((preset) => (
          <MenuItem
            key={preset.id}
            onClick={() => {
              void snoozeThread(
                scopeThreadRef(thread.environmentId, thread.id),
                preset.snoozedUntil,
              );
            }}
          >
            {preset.label}
            <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

/** What a helper asks that this thread started: the thread itself has nothing to answer. */
function HelperQuestion(props: { readonly thread: EnvironmentThreadShell }) {
  const navigate = useNavigate();
  const question = useOpenQuestion(props.thread);
  const { helper, text, options } = question;
  if (helper === undefined || text === null) return null;
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm font-medium wrap-anywhere" dir={textDirection(text)}>
        {text}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <ReplyChips
          replies={options}
          threadTitle={helper.title}
          onSend={(value) => void question.answer(value, "option")}
        />
        <Button
          size="sm-pill"
          variant="outline"
          onClick={() =>
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(scopeThreadRef(helper.environmentId, helper.id)),
            })
          }
        >
          <T context="verb, reply to an agent's question">Answer</T>
        </Button>
      </div>
    </div>
  );
}

/** One thing that waits on the user, answerable without opening its thread. */
export function InboxCard(props: {
  readonly entry: StaffInboxEntry;
  readonly project: EnvironmentProject | undefined;
  readonly now: string;
  readonly canSkip: boolean;
  readonly onSkip: () => void;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { entry, project } = props;
  const { thread } = entry;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const detail = Option.getOrNull(useEnvironmentThread(thread.environmentId, thread.id).data);
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const sendMessage = useSendThreadMessage();
  const markVisited = useMarkThreadVisited();
  const { settleThread } = useThreadActions();
  const [drafts, setDrafts] = useState<Record<string, PendingUserInputDraftAnswer>>({});
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  const requests = detail === null ? null : derivePendingThreadRequests(detail);
  const approval = requests?.approvals[0];
  const input = approval === undefined ? requests?.userInputs[0] : undefined;
  const answerable = input !== undefined && input.responseCapability !== "not_resumable";
  const answers = answerable ? buildPendingUserInputAnswers(input.questions, drafts) : null;
  const message = detail?.messages.findLast(
    (candidate) => candidate.role === "assistant" && candidate.text.trim() !== "",
  );
  const text = message?.text ?? thread.source.latestVisibleMessage?.text ?? "";
  const takesNote = entry.reason === "failed";

  const report = (result: AtomCommandResult<unknown, unknown>, title: string) => {
    if (result._tag === "Success" || isAtomCommandInterrupted(result)) return;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description:
          thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
      }),
    );
  };

  const finish = async () => {
    if (sending) return;
    setSending(true);
    if (answerable && answers !== null) {
      report(
        await respond({
          environmentId: thread.environmentId,
          input: { threadId: thread.id, requestId: input.requestId, answers },
        }),
        gt`Could not send your answer`,
      );
    } else if (note.trim() !== "") {
      await sendMessage(threadRef, note.trim());
    } else {
      markVisited(threadRef, new Date().toISOString());
      // The chief and the leads stay; for a worker, done means it can leave the list.
      if (thread.source.staffRole === undefined)
        report(await settleThread(threadRef), gt`Could not settle the thread`);
    }
    setSending(false);
  };

  // Number keys go to the first question without an answer, or the last one to change it.
  const openQuestion = answerable
    ? (input.questions.find(
        (question) => buildPendingUserInputAnswers([question], drafts) === null,
      ) ?? input.questions.at(-1))
    : undefined;
  const onKey = useStableCallback((event: KeyboardEvent) => {
    if (sending || !isPlainShortcut(event)) return;
    if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) {
      if (answerable ? answers === null : !takesNote) return;
      event.preventDefault();
      void finish();
      return;
    }
    const option = /^[1-9]$/.test(event.key)
      ? openQuestion?.options[Number(event.key) - 1]
      : undefined;
    if (openQuestion === undefined || option === undefined) return;
    event.preventDefault();
    setDrafts((current) => ({
      ...current,
      [openQuestion.id]: togglePendingUserInputOptionSelection(
        openQuestion,
        current[openQuestion.id],
        option.value ?? option.label,
      ),
    }));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window key listener held while mounted.
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  let body: ReactNode = null;
  if (detail === null) body = <Spinner className="mx-auto my-6" />;
  else if (approval !== undefined)
    body = (
      <ChildApproval
        entry={{ thread: threadRef, title: thread.title, approval }}
        onOpenThread={props.onOpen}
      />
    );
  else if (answerable)
    body = input.questions.map((question) => (
      <Question
        key={question.id}
        question={question}
        draft={drafts[question.id]}
        disabled={sending}
        asked={plainReply(text).includes(plainReply(question.question))}
        numbered={question === openQuestion}
        onChange={(draft) => setDrafts((current) => ({ ...current, [question.id]: draft }))}
      />
    ));
  else if (thread.pendingSubagentRequest === "approval")
    body = <ChildThreadApprovals threadRef={threadRef} onOpenThread={props.onOpen} />;
  else if (thread.pendingSubagentRequest === "user_input")
    body = <HelperQuestion thread={thread} />;
  else if (takesNote)
    body = (
      <>
        {thread.runtime?.lastError ? (
          <p className="text-sm text-destructive-foreground wrap-anywhere">
            {thread.runtime.lastError}
          </p>
        ) : null}
        <Textarea
          rows={1}
          disabled={sending}
          aria-label={gt`Add a note`}
          placeholder={gt`Tell it what to do next`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </>
    );

  return (
    <article
      aria-label={thread.title}
      className="relative flex min-w-0 flex-col rounded-xl border border-border bg-card text-card-foreground shadow-lg/5 [&_textarea]:resize-none"
    >
      <header className="flex min-w-0 items-center gap-2 border-b border-border px-4 py-3">
        <InboxThreadIcon entry={entry} project={project} />
        <h2 className="min-w-0 truncate text-sm font-medium" dir={textDirection(thread.title)}>
          {thread.title}
        </h2>
        <Badge variant={INBOX_REASON[entry.reason].variant}>
          {m(INBOX_REASON[entry.reason].label)}
        </Badge>
        <span className="ms-auto shrink-0 text-xs text-muted-foreground">
          {formatRelativeTimeLabel(entry.at, m)}
        </span>
      </header>
      <div className="flex min-w-0 flex-col gap-4 px-4 py-4">
        {text === "" ? null : (
          <div className="max-h-[40vh] min-w-0 overflow-y-auto">
            <ChatMarkdown
              text={text}
              cwd={thread.worktreePath ?? project?.workspaceRoot}
              threadRef={threadRef}
              environmentId={thread.environmentId}
            />
          </div>
        )}
        {body}
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3">
        <span className="me-auto">
          <Button variant="ghost" onClick={props.onOpen}>
            <T>Open thread</T>
          </Button>
        </span>
        <LaterMenu entry={entry} now={props.now} />
        {props.canSkip ? (
          <Button variant="ghost" onClick={props.onSkip}>
            <T context="verb, leave this item for now and show the next one">Skip</T>
          </Button>
        ) : null}
        {answerable || takesNote ? (
          <Button
            disabled={sending || (answerable && answers === null)}
            onClick={() => void finish()}
          >
            <CheckIcon />
            {answerable || note.trim() !== "" ? <T>Send</T> : <T>Done</T>}
          </Button>
        ) : null}
      </footer>
    </article>
  );
}
