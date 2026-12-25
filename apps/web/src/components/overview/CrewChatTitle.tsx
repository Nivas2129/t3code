import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { Link } from "@tanstack/react-router";
import { ChevronDownIcon, NotebookPenIcon, PlusIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { StaffThreadMeta } from "~/components/sidebar/SidebarStaffRows";
import { useChiefCrew, useChiefs, useCrew } from "~/hooks/useChiefs";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { cn } from "~/lib/utils";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";

import { AfterWorkTrack } from "./AfterWork";
import { CrewFace } from "./CrewSprite";
import { Notebook } from "./Notebook";

const THREAD_LIMIT = 12;
const PILL_CLASS_NAME =
  "group/crew flex h-9 min-w-0 max-w-full items-center gap-2 rounded-full border border-border bg-card ps-1 pe-4 text-sm font-medium text-foreground shadow-sm [-webkit-app-region:no-drag]";

/**
 * Who you are talking to. A lead's name opens the list of threads it runs, a chief's its
 * notebook.
 */
export function CrewChatTitle({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const projects = useProjects();
  const threads = useQuietThreadShells();
  const crew = useCrew();
  const chiefCrew = useChiefCrew();
  const { active } = useChiefs();
  const newThread = useNewThreadHandler();
  const chief = thread.source.staffRole === "chief";
  const project = projects.find(
    ({ id, environmentId }) => id === thread.projectId && environmentId === thread.environmentId,
  );
  const member = chief ? chiefCrew : crew.get(thread.projectId);
  // The rule is a setting of the machine the project is on.
  const local = usePrimaryEnvironmentId() === thread.environmentId;
  const name = chief ? (active?.name ?? gt`Chief of Staff`) : (project?.title ?? thread.title);
  const spokenAt = (shell: EnvironmentThreadShell) => shell.latestUserMessageAt ?? shell.createdAt;
  const workers = threads
    .filter(
      (shell) =>
        shell.projectId === thread.projectId &&
        shell.environmentId === thread.environmentId &&
        shell.source.staffRole === undefined &&
        shell.archivedAt === null &&
        shell.deletedAt === null,
    )
    .sort((left, right) => spokenAt(right).localeCompare(spokenAt(left)))
    .slice(0, THREAD_LIMIT);
  const label = (
    <>
      {member ? <CrewFace member={member} lit className="m-0 size-7" /> : null}
      <h2 className="min-w-0 truncate" dir={textDirection(name)}>
        {name}
      </h2>
    </>
  );
  return (
    <div className="pointer-events-none absolute inset-x-24 inset-y-0 flex items-center justify-center *:pointer-events-auto">
      {chief && !local ? (
        <div className={PILL_CLASS_NAME}>{label}</div>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <button
                type="button"
                className={cn(
                  PILL_CLASS_NAME,
                  "cursor-pointer pe-3 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                )}
                {...(chief ? { "aria-label": gt`${{ name }}: notebook` } : {})}
              />
            }
          >
            {label}
            {chief ? (
              <NotebookPenIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            )}
          </PopoverTrigger>
          <PopoverPopup side="bottom" align="center" {...(chief ? { initialFocus: false } : {})}>
            {chief ? (
              <Notebook threadId={thread.id} member={member} />
            ) : (
              <div className="w-80">
                {local ? (
                  <div className="mb-2 border-b border-border px-2 pt-1 pb-3">
                    <AfterWorkTrack projectId={thread.projectId} member={member} />
                  </div>
                ) : null}
                {workers.length === 0 ? (
                  <p className="px-2 py-1.5 text-sm text-muted-foreground">
                    <T>No threads yet. They show up here when the lead starts one.</T>
                  </p>
                ) : (
                  <ul>
                    {workers.map((worker) => (
                      <li key={worker.id}>
                        <Link
                          to="/$environmentId/$threadId"
                          params={buildThreadRouteParams(
                            scopeThreadRef(worker.environmentId, worker.id),
                          )}
                          onClick={() => setOpen(false)}
                          className="flex h-9 items-center gap-2 rounded-lg px-2 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        >
                          <span
                            className="min-w-0 flex-1 truncate"
                            dir={textDirection(worker.title)}
                          >
                            {worker.title}
                          </span>
                          <StaffThreadMeta thread={worker} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <Button
                  size="sm"
                  variant="ghost-muted"
                  className="mt-1"
                  onClick={() => {
                    setOpen(false);
                    void newThread(scopeProjectRef(thread.environmentId, thread.projectId));
                  }}
                >
                  <PlusIcon />
                  <T>New thread</T>
                </Button>
              </div>
            )}
          </PopoverPopup>
        </Popover>
      )}
    </div>
  );
}
