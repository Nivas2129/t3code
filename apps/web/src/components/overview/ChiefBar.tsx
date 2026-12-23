import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  BUILT_IN_PLAYS,
  type BuiltInPlay,
  nextPlaySlot,
  pullRequestLinkIn,
  startPlay,
} from "@t3tools/client-runtime/plays";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, Play, PromptHabit } from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowUpIcon,
  CompassIcon,
  type LucideIcon,
  PlayIcon,
  RocketIcon,
  ScanSearchIcon,
  SettingsIcon,
  ShipIcon,
  PaintbrushIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { Textarea } from "~/components/ui/textarea";
import { useEnsureStaffThread, useOpenStaffThread } from "~/hooks/useOpenStaffThread";
import { useRunReply } from "~/hooks/useRunReply";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { textDirection } from "~/textDirection";

import { CHIEF_CREW, type CrewPose } from "./crew";
import { CrewSprite } from "./CrewSprite";
import { PlaysDialog } from "./PlaysDialog";

const PLAY_ICON = {
  "review-loop": ScanSearchIcon,
  ship: ShipIcon,
  polish: PaintbrushIcon,
  "run-app": RocketIcon,
  "whats-next": CompassIcon,
} satisfies Record<BuiltInPlay["id"], LucideIcon>;

function chiefPose(chief: EnvironmentThreadShell | undefined, sending: boolean): CrewPose {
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

/** The one place to type: the chief stands on it, says where things are, and takes the next job. */
export function ChiefBar(props: {
  readonly environmentId: EnvironmentId;
  readonly chief: EnvironmentThreadShell | undefined;
  readonly plays: ReadonlyArray<Play>;
  readonly ideas: ReadonlyArray<PromptHabit>;
  readonly onPlaysChange: (plays: ReadonlyArray<Play>) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { chief, environmentId } = props;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [managing, setManaging] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const ensureStaff = useEnsureStaffThread();
  const openStaff = useOpenStaffThread();
  const sendMessage = useSendThreadMessage();
  const pose = chiefPose(chief, sending);
  const slot = nextPlaySlot(text);
  const pullRequest = pullRequestLinkIn(text);

  const selectSlot = (value: string, from = 0) => {
    const target = nextPlaySlot(value, from);
    const element = field.current;
    if (element === null) return false;
    element.focus();
    if (target === null) return false;
    element.setSelectionRange(target.start, target.end);
    return true;
  };
  const fill = (prompt: string) => {
    const next = startPlay(prompt, text);
    // The selection below needs the new text in the field.
    flushSync(() => setText(next));
    if (!selectSlot(next)) field.current?.setSelectionRange(next.length, next.length);
  };
  const submit = async () => {
    const message = text.trim();
    if (message === "" || sending) return;
    if (slot !== null) {
      selectSlot(text);
      return;
    }
    setSending(true);
    const threadId = await ensureStaff({ environmentId, existing: chief?.id });
    const sent =
      threadId !== null && (await sendMessage(scopeThreadRef(environmentId, threadId), message));
    setSending(false);
    if (sent) setText((current) => (current.trim() === message ? "" : current));
  };

  const said = useRunReply(chief) ?? "";
  // A pasted pull request narrows the row to what can be done with it.
  const builtIn = BUILT_IN_PLAYS.filter((play) => pullRequest === null || play.takesPullRequest);
  const own = pullRequest === null ? props.plays : [];

  return (
    <div className="scrollbar-gutter-both relative z-10 overflow-visible bg-background pb-5">
      <div className="mx-auto w-full max-w-4xl px-5">
        {/* The page scrolls out of sight behind the chief. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-full h-40 bg-linear-to-t from-background from-65% to-transparent" />
        <div className="pointer-events-none relative -mt-28 flex h-28 items-end gap-3 *:pointer-events-auto">
          <button
            type="button"
            aria-label={gt`Open the Chief of Staff thread`}
            onClick={() => void openStaff({ environmentId, existing: chief?.id })}
            className="group/crew relative z-10 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <CrewSprite member={CHIEF_CREW} pose={pose} className="size-24 sm:size-28" />
          </button>
          <button
            type="button"
            onClick={() => void openStaff({ environmentId, existing: chief?.id })}
            className="mb-3 min-w-0 max-w-xl cursor-pointer rounded-2xl rounded-bl-sm border border-border bg-card px-3.5 py-2 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span
              key={pose === "working" ? pose : said}
              className="line-clamp-2 motion-safe:animate-step-in wrap-anywhere"
              dir={textDirection(said)}
            >
              {pose === "working" ? (
                <T>On it. I'll come back when there is something to tell you.</T>
              ) : said === "" ? (
                <T>Tell me what you want done. I'll put the right project on it.</T>
              ) : (
                said
              )}
            </span>
          </button>
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <span
            className="relative min-w-0 flex-1 [&_textarea]:resize-none"
            ref={(node) => {
              field.current = node?.querySelector("textarea") ?? null;
            }}
          >
            <Textarea
              rows={1}
              size="lg"
              aria-label={gt`Message your Chief of Staff`}
              placeholder={gt`What should get done?`}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Escape" && text !== "") {
                  event.preventDefault();
                  setText("");
                } else if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void submit();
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
          <Button
            type="submit"
            size="icon-lg"
            aria-label={gt`Send to your Chief of Staff`}
            disabled={text.trim() === "" || sending}
          >
            <ArrowUpIcon />
          </Button>
        </form>
        <div className="-mx-5 mt-2.5 flex min-h-7 items-center gap-1.5 overflow-x-auto px-5 scrollbar-none *:shrink-0 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {slot === null ? (
            <>
              {own.map((play) => (
                <Button
                  key={play.id}
                  size="sm-pill"
                  variant="outline"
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
                    variant="outline"
                    title={play.prompt}
                    onClick={() => fill(play.prompt)}
                  >
                    <Icon />
                    {m(play.title)}
                  </Button>
                );
              })}
              <Button size="sm-pill" variant="ghost-muted" onClick={() => setManaging(true)}>
                <SettingsIcon />
                {props.ideas.length > 0 ? (
                  <T>
                    Plays, <Var>{props.ideas.length}</Var> to save
                  </T>
                ) : (
                  <T>Plays</T>
                )}
              </Button>
            </>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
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
          )}
        </div>
      </div>
      {managing ? (
        <PlaysDialog
          environmentId={environmentId}
          plays={props.plays}
          ideas={props.ideas}
          onChange={props.onPlaysChange}
          onClose={() => setManaging(false)}
        />
      ) : null}
    </div>
  );
}
