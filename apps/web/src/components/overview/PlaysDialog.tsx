import { BUILT_IN_PLAYS, newPlay, nextPlaySlot } from "@t3tools/client-runtime/plays";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PromptHabit } from "@t3tools/contracts/project";
import type { ScheduledTaskUpsertSchedule } from "@t3tools/contracts/scheduledTask";
import { MAX_PLAYS, type Play } from "@t3tools/contracts/settings";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { PencilIcon, PlusIcon, RepeatIcon, Trash2Icon } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Textarea } from "~/components/ui/textarea";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useEnsureStaffThread } from "~/hooks/useOpenStaffThread";
import { randomUUID } from "~/lib/utils";
import { readThreadShell } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";

const REPEATS = [
  {
    id: "weekdays",
    label: msg("Weekdays at 09:00"),
    schedule: { type: "fixed_time", timeOfDay: "09:00", weekdays: [1, 2, 3, 4, 5] },
  },
  {
    id: "daily",
    label: msg("Every day at 09:00"),
    schedule: { type: "fixed_time", timeOfDay: "09:00" },
  },
  { id: "hourly", label: msg("Every hour"), schedule: { type: "interval", everyMs: 3_600_000 } },
] as const satisfies ReadonlyArray<{
  id: string;
  label: string;
  schedule: ScheduledTaskUpsertSchedule;
}>;

/** Repeats a play in the chief's own thread, through the scheduled tasks everything else uses. */
function useRepeatPlay(environmentId: EnvironmentId) {
  const gt = useGT();
  const m = useMessages();
  const ensureStaff = useEnsureStaffThread();
  const upsert = useAtomCommand(serverEnvironment.upsertScheduledTask, { reportFailure: false });
  return async (play: Play, repeat: (typeof REPEATS)[number]) => {
    const threadId = await ensureStaff({ environmentId });
    const chief =
      threadId === null ? null : readThreadShell(scopeThreadRef(environmentId, threadId));
    if (chief === null) return;
    const result = await upsert({
      environmentId,
      input: {
        title: play.title,
        prompt: play.prompt,
        enabled: true,
        schedule: repeat.schedule,
        projectId: chief.projectId,
        threadId: chief.id,
        threadMode: "continue",
        workspaceStrategy: { type: "root" },
        modelSelection: chief.modelSelection,
        runtimeMode: chief.runtimeMode,
        interactionMode: chief.interactionMode,
        creationSource: "web",
      },
    });
    if (result._tag === "Success") {
      toastManager.add({
        type: "success",
        title: gt`${{ play: play.title }} now repeats`,
        description: gt`${{ when: m(repeat.label) }}. Change it in Settings, Scheduled tasks.`,
      });
    } else if (!isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not repeat the play`,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
        }),
      );
    }
  };
}

function PlayEditor(props: {
  readonly play: Play;
  readonly onSave: (play: Play) => void;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const id = useId();
  const [title, setTitle] = useState(props.play.title);
  const [prompt, setPrompt] = useState(props.play.prompt);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave({ ...props.play, title: title.trim(), prompt: prompt.trim() });
      }}
    >
      <DialogPanel>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-title`}>
              <T context="a play's name">Name</T>
            </Label>
            <Input
              id={`${id}-title`}
              maxLength={80}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-prompt`}>
              <T>What to tell your Chief of Staff</T>
            </Label>
            <Textarea
              id={`${id}-prompt`}
              rows={5}
              maxLength={8_000}
              autoFocus
              value={prompt}
              placeholder={gt`Check the error dashboard for {period} and fix what is new`}
              onChange={(event) => setPrompt(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              <T>
                Put braces around what changes each time, like <code>{"{link}"}</code>. You fill it
                in when you use the play.
              </T>
            </p>
          </div>
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button variant="ghost" onClick={props.onCancel}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={title.trim() === "" || prompt.trim() === ""}>
          <T>Save play</T>
        </Button>
      </DialogFooter>
    </form>
  );
}

function PlayButton(props: {
  readonly title: string;
  readonly prompt: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="group/play me-2 min-w-0 flex-1 cursor-pointer rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span
        className="block truncate text-sm font-medium underline-offset-4 group-hover/play:underline"
        dir="auto"
      >
        {props.title}
      </span>
      <span className="block truncate text-xs text-muted-foreground" dir="auto">
        {props.prompt}
      </span>
    </button>
  );
}

export function PlaysDialog(props: {
  readonly environmentId: EnvironmentId;
  readonly plays: ReadonlyArray<Play>;
  /** What the user types often and has not saved. */
  readonly ideas: ReadonlyArray<PromptHabit>;
  readonly onChange: (plays: ReadonlyArray<Play>) => void;
  /** Puts the play in the bar. */
  readonly onUse: (prompt: string) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const repeatPlay = useRepeatPlay(props.environmentId);
  const [editing, setEditing] = useState<Play | null>(null);
  const { plays } = props;
  const full = plays.length >= MAX_PLAYS;
  const save = (play: Play) => {
    props.onChange(
      plays.some((candidate) => candidate.id === play.id)
        ? plays.map((candidate) => (candidate.id === play.id ? play : candidate))
        : [...plays, play],
    );
    setEditing(null);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogPopup className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing === null ? <T>Plays</T> : <T>Edit play</T>}</DialogTitle>
          <DialogDescription>
            <T>Requests you send often. Pick one to put it in the bar.</T>
          </DialogDescription>
        </DialogHeader>
        {editing !== null ? (
          <PlayEditor
            key={editing.id}
            play={editing}
            onSave={save}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <>
            <DialogPanel>
              <div className="flex flex-col gap-6">
                {props.ideas.length === 0 ? null : (
                  <section>
                    <h3 className="mb-1 text-sm font-medium">
                      <T>You keep typing these</T>
                    </h3>
                    <p className="mb-2 text-xs text-muted-foreground">
                      <T>Counted on this machine from your last two months of messages.</T>
                    </p>
                    <ul className="flex flex-col">
                      {props.ideas.map((idea) => (
                        <li
                          key={idea.text}
                          className="flex items-center gap-3 border-b border-border py-2 last:border-b-0"
                        >
                          <span className="min-w-0 flex-1 truncate text-sm" dir="auto">
                            {idea.text}
                          </span>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            <T>
                              <Var>{idea.count}</Var> times
                            </T>
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={full}
                            aria-label={gt`Save ${{ request: idea.text }} as a play`}
                            onClick={() => save(newPlay(randomUUID(), idea.text))}
                          >
                            <PlusIcon />
                            <T context="verb, keep this request">Save</T>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <section>
                  <h3 className="mb-1 text-sm font-medium">
                    <T>Your plays</T>
                  </h3>
                  {plays.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {props.ideas.length === 0 ? (
                        <T>
                          None yet. Requests you send in three threads or more will show up here to
                          save.
                        </T>
                      ) : (
                        <T>None yet. Save one above, or write your own.</T>
                      )}
                    </p>
                  ) : (
                    <ul className="flex flex-col">
                      {plays.map((play) => (
                        <li
                          key={play.id}
                          className="flex items-center gap-1 border-b border-border py-2 last:border-b-0"
                        >
                          <PlayButton
                            title={play.title}
                            prompt={play.prompt}
                            onClick={() => props.onUse(play.prompt)}
                          />
                          {/* Nobody is there to fill a part in when it runs on its own. */}
                          {nextPlaySlot(play.prompt) === null ? (
                            <Menu>
                              <MenuTrigger
                                render={
                                  <Button
                                    size="icon-sm"
                                    variant="ghost-muted"
                                    aria-label={gt`Repeat ${{ play: play.title }}`}
                                    title={gt`Repeat on a schedule`}
                                  />
                                }
                              >
                                <RepeatIcon />
                              </MenuTrigger>
                              <MenuPopup align="end">
                                {REPEATS.map((repeat) => (
                                  <MenuItem
                                    key={repeat.id}
                                    onClick={() => void repeatPlay(play, repeat)}
                                  >
                                    {m(repeat.label)}
                                  </MenuItem>
                                ))}
                              </MenuPopup>
                            </Menu>
                          ) : null}
                          <Button
                            size="icon-sm"
                            variant="ghost-muted"
                            aria-label={gt`Edit ${{ play: play.title }}`}
                            onClick={() => setEditing(play)}
                          >
                            <PencilIcon />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost-destructive"
                            aria-label={gt`Delete ${{ play: play.title }}`}
                            onClick={() => {
                              props.onChange(plays.filter((candidate) => candidate.id !== play.id));
                              const toast = toastManager.add({
                                type: "success",
                                title: gt`Deleted ${{ play: play.title }}`,
                                actionProps: {
                                  children: gt`Undo`,
                                  onClick: () => {
                                    props.onChange(plays);
                                    toastManager.close(toast);
                                  },
                                },
                              });
                            }}
                          >
                            <Trash2Icon />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section>
                  <h3 className="mb-1 text-sm font-medium">
                    <T>Built in</T>
                  </h3>
                  <ul className="flex flex-col">
                    {BUILT_IN_PLAYS.map((play) => (
                      <li
                        key={play.id}
                        className="flex border-b border-border py-2 last:border-b-0"
                      >
                        <PlayButton
                          title={m(play.title)}
                          prompt={play.prompt}
                          onClick={() => props.onUse(play.prompt)}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </DialogPanel>
            <DialogFooter>
              <Button
                variant="outline"
                disabled={full}
                onClick={() => setEditing({ id: randomUUID(), title: "", prompt: "" })}
              >
                <PlusIcon />
                <T>Write a play</T>
              </Button>
              <Button onClick={props.onClose}>
                <T>Done</T>
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogPopup>
    </Dialog>
  );
}
