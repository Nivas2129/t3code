import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { AFTER_WORK_STOPS, type AfterWork as Rule } from "@t3tools/contracts/settings";
import { T, useGT } from "gt-react";
import { FlagIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { usePrimarySettings, useUpdatePrimarySettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";

import type { CrewMember } from "./crew";
import { CrewSprite } from "./CrewSprite";

const ASK_FIRST: Rule = { review: false, upTo: "report" };

const NAMES = {
  report: <T context="a stop: tell the user first">Ask me</T>,
  commit: <T context="verb, git">Commit</T>,
  push: <T context="verb, git">Push</T>,
  "pull-request": <T>Open PR</T>,
} satisfies Record<Rule["upTo"], ReactNode>;

/** How far a project's lead takes finished work alone: its character walks to where it stops. */
export function AfterWorkTrack(props: {
  readonly projectId: ProjectId;
  readonly member: CrewMember | undefined;
}) {
  const gt = useGT();
  const name = useId();
  const rules = usePrimarySettings((settings) => settings.projectAfterWork);
  const update = useUpdatePrimarySettings();
  const projects = useProjects();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const [walking, setWalking] = useState(false);
  const rule = rules[props.projectId] ?? ASK_FIRST;
  const place = AFTER_WORK_STOPS.indexOf(rule.upTo) / (AFTER_WORK_STOPS.length - 1);
  // Branches are named per project, so this one stays where it is.
  const withoutBase = { review: rule.review, upTo: rule.upTo };
  const save = (next: Rule) => update({ projectAfterWork: { ...rules, [props.projectId]: next } });
  const others = projects.filter(
    ({ id, environmentId, isScratch }) =>
      isScratch !== true &&
      environmentId === primaryEnvironmentId &&
      ((rules[id] ?? ASK_FIRST).upTo !== rule.upTo ||
        (rules[id] ?? ASK_FIRST).review !== rule.review),
  );
  const what = {
    report: gt`Brings you the result and waits for your word.`,
    commit: gt`Commits, then tells you.`,
    push: gt`Commits and pushes the branch, then tells you.`,
    "pull-request": gt`Commits, pushes and opens a pull request, then tells you.`,
  } satisfies Record<Rule["upTo"], string>;
  return (
    <fieldset
      className="w-80 max-w-full"
      style={
        { "--place": place, "--crew": props.member?.color ?? "var(--foreground)" } as CSSProperties
      }
    >
      <legend className="text-sm font-medium">
        <T>When the work is done</T>
      </legend>
      <p className="mt-0.5 text-xs text-muted-foreground">{what[rule.upTo]}</p>
      <div className="relative mx-8 mt-1 h-20">
        <span
          className="after-work-walker absolute bottom-3 -ms-8"
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget) setWalking(false);
          }}
        >
          <CrewSprite
            member={props.member}
            pose={walking ? "working" : rule.upTo === "report" ? "idle" : "done"}
            className="size-16"
          />
        </span>
        <span aria-hidden className="absolute inset-x-0 bottom-3 h-0.5 rounded-full bg-border">
          <span className="after-work-line block h-full rounded-full" />
        </span>
      </div>
      <div className="-mt-4.5 flex justify-between">
        {AFTER_WORK_STOPS.map((stop, index) => (
          <label
            key={stop}
            className="relative flex w-16 cursor-pointer flex-col items-center gap-1.5 rounded-md pt-0.5 pb-1 text-center text-xs text-muted-foreground transition-colors duration-150 hover:text-foreground has-checked:font-medium has-checked:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name={name}
              value={stop}
              checked={rule.upTo === stop}
              onChange={() => {
                setWalking(true);
                save({ ...rule, upTo: stop });
              }}
              className="absolute size-0 opacity-0"
            />
            <span
              aria-hidden
              className={cn(
                "size-3 rounded-full border-2 border-popover transition-colors delay-150 duration-200",
                index / (AFTER_WORK_STOPS.length - 1) <= place ? "bg-(--crew)" : "bg-border",
              )}
            />
            {NAMES[stop]}
          </label>
        ))}
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm">
        <Checkbox
          checked={rule.review}
          onCheckedChange={(review) => save({ ...rule, review: review === true })}
        />
        <T>Have someone else review it first</T>
      </label>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <span className="shrink-0">
          <T>Pull requests go into</T>
        </span>
        <Input
          key={rule.base ?? ""}
          size="sm"
          className="min-w-0 flex-1"
          defaultValue={rule.base ?? ""}
          placeholder={gt`any branch`}
          maxLength={200}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          onBlur={(event) => {
            const base = event.currentTarget.value.trim();
            if (base !== (rule.base ?? "")) save({ ...withoutBase, ...(base ? { base } : {}) });
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </label>
      {others.length > 0 ? (
        <div className="mt-2 -ms-2">
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() =>
              update({
                projectAfterWork: {
                  ...rules,
                  ...Object.fromEntries(
                    others.map(({ id }) => [id, { ...rules[id], ...withoutBase }]),
                  ),
                },
              })
            }
          >
            <T>Do this in every project</T>
          </Button>
        </div>
      ) : null}
    </fieldset>
  );
}

/** Says how far a project's lead goes alone, and lets the user change it. */
export function AfterWorkButton(props: {
  readonly projectId: ProjectId;
  readonly projectTitle: string;
  readonly member: CrewMember | undefined;
}) {
  const gt = useGT();
  const rule =
    usePrimarySettings((settings) => settings.projectAfterWork)[props.projectId] ?? ASK_FIRST;
  const label = {
    report: rule.review ? gt`Reviews, then asks` : gt`Asks before it ships`,
    commit: rule.review ? gt`Reviews and commits` : gt`Commits`,
    push: rule.review ? gt`Reviews and pushes` : gt`Commits and pushes`,
    "pull-request": rule.review ? gt`Reviews and opens a PR` : gt`Opens a PR`,
  } satisfies Record<Rule["upTo"], string>;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            size="xs"
            variant="ghost-muted"
            aria-label={gt`When work in ${{ project: props.projectTitle }} is done: ${{ rule: label[rule.upTo] }}. Change`}
          />
        }
      >
        <FlagIcon />
        {label[rule.upTo]}
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="start">
        <AfterWorkTrack projectId={props.projectId} member={props.member} />
      </PopoverPopup>
    </Popover>
  );
}
