import { BUILT_IN_PLAYS, nextPlaySlot } from "@t3tools/client-runtime/plays";
import { resolveCrewFloor } from "@t3tools/client-runtime/state/crew-floor";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { T, useMessages, Var } from "gt-react";
import { PlayIcon } from "lucide-react";
import { useRef } from "react";

import { Button } from "~/components/ui/button";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useOpenStaffThread } from "~/hooks/useOpenStaffThread";
import { usePrimarySettings } from "~/hooks/useSettings";
import { useProjects, useQuietThreadShells } from "~/state/entities";

import { Bench } from "./Bench";
import { PLAY_ICON } from "./ChiefBar";
import { assignCrew, CHIEF_CREW } from "./crew";
import { CrewSprite } from "./CrewSprite";
import { perkUp } from "./handOver";

const PLAY_LIMIT = 5;
const CREW_LIMIT = 6;

/** Marks the first part to fill in, so typing replaces it. */
function selectSlot(editor: Element | null | undefined) {
  if (editor == null) return;
  const nodes = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  for (let node = nodes.nextNode(); node !== null; node = nodes.nextNode()) {
    const slot = nextPlaySlot(node.textContent ?? "");
    if (slot === null) continue;
    getSelection()?.setBaseAndExtent(node, slot.start, node, slot.end);
    return;
  }
}

/** What the chief, or a lead, says before the first message. */
export function StaffHello(props: {
  readonly thread: EnvironmentThreadShell;
  /** Puts a play in the composer and focuses it. */
  readonly onPlay: (prompt: string) => void;
}) {
  const m = useMessages();
  const now = useNowMinute();
  const openStaff = useOpenStaffThread();
  const projects = useProjects();
  const threads = useQuietThreadShells();
  const plays = usePrimarySettings((settings) => settings.plays);
  const picks = usePrimarySettings((settings) => settings.projectCrew);
  const stage = useRef<HTMLDivElement>(null);
  const { thread } = props;
  const chief = thread.source.staffRole === "chief";
  const crew = assignCrew(projects, picks);
  const project = projects.find(
    ({ id, environmentId }) => id === thread.projectId && environmentId === thread.environmentId,
  );
  const stations = chief
    ? Object.values(resolveCrewFloor(projects, threads, { now }).stations).flat()
    : [];
  const builtIn = BUILT_IN_PLAYS.map((play) => ({
    ...play,
    title: m(play.title),
    Icon: PLAY_ICON[play.id],
  }));
  // The one that needs nothing filled in comes first. It looks across projects, so only the chief has it.
  const offered = [
    ...builtIn.filter(({ id }) => chief && id === "whats-next"),
    ...plays.map((play) => ({ ...play, Icon: PlayIcon })),
    ...builtIn.filter(({ id }) => id !== "whats-next"),
  ].slice(0, PLAY_LIMIT);
  const start = (prompt: string) => {
    perkUp(stage.current?.querySelector(".crew-sprite"));
    props.onPlay(
      chief || project === undefined ? prompt : prompt.replace("{project}", () => project.title),
    );
    // The composer puts the caret at the end on a later frame, which would undo the selection.
    window.setTimeout(
      () => selectSlot(document.activeElement?.closest("[contenteditable=true]")),
      100,
    );
  };
  return (
    <div ref={stage} className="m-auto flex w-full max-w-2xl flex-col items-center px-5 py-8">
      <CrewSprite
        member={chief ? CHIEF_CREW : crew.get(thread.projectId)}
        pose="idle"
        className="crew-pose-replay size-32"
      />
      <h2 className="mt-4 text-center text-2xl font-semibold tracking-tight text-balance">
        {chief || project === undefined ? (
          <T>What should get done?</T>
        ) : (
          <T>
            What's next for <Var>{project.title}</Var>?
          </T>
        )}
      </h2>
      <p className="mt-1.5 max-w-lg text-center text-sm text-balance text-muted-foreground">
        {chief ? (
          <T>
            Say it in your own words. I'll put the right project on it and bring you the result.
          </T>
        ) : (
          <T>I'll split it up, hand it to workers and check what they bring back.</T>
        )}
      </p>
      <div className="crew-deal mt-5 flex flex-wrap justify-center gap-1.5">
        {offered.map(({ id, title, prompt, Icon }) => (
          <Button
            key={id}
            size="sm-pill"
            variant="outline"
            title={prompt}
            onClick={() => start(prompt)}
          >
            <Icon />
            <span className="max-w-48 truncate">{title}</span>
          </Button>
        ))}
      </div>
      {stations.length === 0 ? null : (
        <section className="mt-12 w-full">
          <h3 className="mb-3 text-sm font-medium text-muted-foreground">
            <T>Or go straight to a project</T>
          </h3>
          <Bench
            stations={stations}
            crew={crew}
            limit={CREW_LIMIT}
            onOpen={({ project: { environmentId, id }, lead }) =>
              void openStaff({ environmentId, projectId: id, existing: lead?.id })
            }
          />
        </section>
      )}
    </div>
  );
}
