import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { type Chief, CHIEF_NAME_MAX_CHARS, chiefOfProject } from "@t3tools/contracts/settings";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { T, useGT, Var } from "gt-react";
import { PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { TraitsPicker } from "~/components/chat/TraitsPicker";
import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import { crewById, EVERYONE } from "~/components/overview/crew";
import { CastGrid } from "~/components/overview/CrewPicker";
import { CrewFace, CrewSprite } from "~/components/overview/CrewSprite";
import { resolveDefaultModelSettingsPresentation } from "~/components/settings/ProjectDefaultsSettings.logic";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "~/components/settings/settingsLayout";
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
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { toastManager } from "~/components/ui/toast";
import {
  chiefOfShell,
  useChiefs,
  useChiefsDialog,
  useCrew,
  useRememberChief,
} from "~/hooks/useChiefs";
import { useSwitchChief } from "~/hooks/useOpenStaffThread";
import { usePrimarySettings, useUpdatePrimarySettings } from "~/hooks/useSettings";
import { useThreadActions } from "~/hooks/useThreadActions";
import { cn, randomUUID } from "~/lib/utils";
import { getCustomModelOptionsByInstance } from "~/modelSelection";
import { providerInstanceEntriesFor } from "~/providerInstances";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { primaryServerProvidersAtom } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";

import { chiefsToSave, projectFolders } from "./chiefsDraft";

const MAX_CHIEFS = 8;

/** The parts of having several chiefs that are there on every page. */
export function Chiefs() {
  useRememberChief();
  const open = useChiefsDialog((state) => state.open);
  return (
    <Dialog open={open} onOpenChange={(next) => useChiefsDialog.setState({ open: next })}>
      <DialogPopup className="max-w-xl">{open ? <ChiefsForm /> : null}</DialogPopup>
    </Dialog>
  );
}

/** Saves the chiefs, and moves their chats and leads to a changed account. */
function useSaveChiefs() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const before = usePrimarySettings((settings) => settings.chiefs);
  const overrides = usePrimarySettings((settings) => settings.projectSettingsOverrides);
  const threads = useQuietThreadShells();
  const updateSettings = useUpdatePrimarySettings();
  const { archiveThread } = useThreadActions();
  const setModel = useOrchestrationCommand(threadEnvironment.setModelSelection, {
    reportFailure: false,
  });
  const apply = async (chiefs: ReadonlyArray<Chief>, gone: ReadonlyArray<Chief>) => {
    if (environmentId === null) return;
    const staff = threads.filter(
      (thread) =>
        thread.environmentId === environmentId &&
        thread.archivedAt === null &&
        thread.source.staffRole !== undefined,
    );
    const left = staff.filter(({ id }) => gone.some(({ threadId }) => threadId === id));
    const moves = staff.flatMap((thread) => {
      const next = chiefOfShell(chiefs, thread)?.modelSelection;
      const last = chiefOfShell(before, thread)?.modelSelection;
      return next == null ||
        left.includes(thread) ||
        JSON.stringify(next) === JSON.stringify(last) ||
        // The project's own choice stands.
        (thread.source.staffRole === "lead" &&
          overrides[thread.projectId]?.defaultModelSelection != null)
        ? []
        : [{ thread, modelSelection: next }];
    });
    const results = await Promise.all([
      ...moves.map(({ thread, modelSelection }) =>
        setModel({ environmentId, input: { threadId: thread.id, modelSelection } }),
      ),
      ...left.map((thread) => archiveThread(scopeThreadRef(environmentId, thread.id))),
    ]);
    const busy = [...moves.map(({ thread }) => thread), ...left].filter(
      (_, index) => results[index]?._tag === "Failure",
    );
    if (busy.length > 0)
      toastManager.add({
        type: "warning",
        title: gt`Some are still at work`,
        description: gt`${{ names: busy.map(({ title }) => title).join(", ") }} stayed as before. Change the model in their chat, or archive it, once they finish.`,
      });
  };
  return (
    chiefs: ReadonlyArray<Chief>,
    gone: ReadonlyArray<Chief>,
    on: { readonly onSaved: () => void; readonly onFailed: () => void },
  ) =>
    updateSettings(
      { chiefs },
      {
        onFailed: on.onFailed,
        onSaved: () => {
          on.onSaved();
          void apply(chiefs, gone);
        },
      },
    );
}

function ChiefsForm() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const saved = usePrimarySettings((settings) => settings.chiefs);
  const projects = useProjects().filter(
    (project) => project.environmentId === environmentId && project.isScratch !== true,
  );
  const threads = useQuietThreadShells();
  const { active } = useChiefs();
  const leads = useCrew();
  const save = useSaveChiefs();
  const switchChief = useSwitchChief();
  const [saving, setSaving] = useState(false);

  /** Whoever is neither a chief yet nor leads a project, so no face stands for two. */
  const newChief = (name: string, others: ReadonlyArray<Chief>): Chief => {
    const busy = new Set([...leads.values()].map(({ id }) => id));
    const free = EVERYONE.slice(1).filter(({ id }) => !others.some(({ crew }) => crew === id));
    return {
      id: randomUUID(),
      name,
      crew: (free.findLast(({ id }) => !busy.has(id)) ?? free.at(-1))?.id ?? null,
      threadId: null,
      projectIds: [],
      modelSelection: null,
    };
  };
  const [chiefs, setChiefs] = useState<ReadonlyArray<Chief>>(() => {
    if (saved.length > 0) return saved;
    // The chief there is keeps its conversation.
    const first: Chief = {
      id: randomUUID(),
      name: gt`Personal`,
      crew: null,
      threadId:
        threads.find(
          (thread) =>
            thread.source.staffRole === "chief" &&
            thread.archivedAt === null &&
            thread.environmentId === environmentId,
        )?.id ?? null,
      projectIds: [],
      modelSelection: null,
    };
    return [first, newChief(gt`Work`, [first])];
  });
  const [owners, setOwners] = useState<ReadonlyMap<ProjectId, string>>(
    () => new Map(projects.map(({ id }) => [id, chiefOfProject(saved, id)?.id ?? ""])),
  );
  const ownerOf = (id: ProjectId) =>
    chiefs.find((chief) => chief.id === owners.get(id)) ?? chiefs[0]!;
  const give = (ids: ReadonlyArray<ProjectId>, chief: Chief) =>
    setOwners(new Map([...owners, ...ids.map((id) => [id, chief.id] as const)]));
  const change = (id: string, patch: Partial<Chief>) =>
    setChiefs(chiefs.map((chief) => (chief.id === id ? { ...chief, ...patch } : chief)));
  const gone = saved.filter(({ id }) => !chiefs.some((chief) => chief.id === id));
  const close = () => useChiefsDialog.setState({ open: false });

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Your Chiefs of Staff</T>
        </DialogTitle>
        <DialogDescription>
          <T>
            Each has its own chat, projects and account, so work and personal things stay apart.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <ul className="flex flex-col gap-4">
          {chiefs.map((chief) => (
            <ChiefRow
              key={chief.id}
              chief={chief}
              taken={chiefs.flatMap((other) =>
                other === chief ? [] : [crewById(other.crew)?.id ?? ""],
              )}
              onChange={(patch) => change(chief.id, patch)}
              onRemove={
                chiefs.length < 2
                  ? null
                  : () => setChiefs(chiefs.filter((other) => other !== chief))
              }
            />
          ))}
        </ul>
        {gone.length > 0 ? (
          <p role="status" className="mt-3 text-sm text-warning-foreground">
            <T>
              The chat with <Var>{gone.map(({ name }) => name).join(", ")}</Var> goes to the
              archive. Its projects and their threads go to <Var>{chiefs[0]!.name}</Var>.
            </T>
          </p>
        ) : null}
        {chiefs.length < MAX_CHIEFS ? (
          <Button
            size="sm"
            variant="ghost-muted"
            className="mt-3"
            onClick={() => setChiefs([...chiefs, newChief("", chiefs)])}
          >
            <PlusIcon />
            <T>Add another</T>
          </Button>
        ) : null}
        {chiefs.length > 1 && projects.length > 0 ? (
          <section className="mt-6">
            <h3 className="text-sm font-medium">
              <T>Who has which projects</T>
            </h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              <T>Click a face to give them a project, or a whole folder.</T>
            </p>
            {projectFolders(projects).map((folder) => {
              const inFolder = new Set(folder.projects.map(({ id }) => ownerOf(id)));
              return (
                <div key={folder.path} className="mt-4">
                  <ProjectOwner
                    name={folder.name}
                    path={folder.path}
                    chiefs={chiefs}
                    owner={inFolder.size === 1 ? [...inFolder][0] : undefined}
                    onGive={(chief) =>
                      give(
                        folder.projects.map(({ id }) => id),
                        chief,
                      )
                    }
                  />
                  <ul>
                    {folder.projects.map((project) => (
                      <li key={project.id}>
                        <ProjectOwner
                          name={project.title}
                          chiefs={chiefs}
                          owner={ownerOf(project.id)}
                          onGive={(chief) => give([project.id], chief)}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>
        ) : null}
      </DialogPanel>
      <DialogFooter>
        <Button variant="ghost-muted" onClick={close}>
          <T>Cancel</T>
        </Button>
        <Button
          disabled={saving || (chiefs.length > 1 && chiefs.some(({ name }) => name.trim() === ""))}
          onClick={() => {
            setSaving(true);
            const added = chiefs.find(({ id }) => !saved.some((chief) => chief.id === id));
            save(chiefsToSave(chiefs, owners), gone, {
              onFailed: () => setSaving(false),
              onSaved: () => {
                close();
                // The one the user came to make.
                if (chiefs.length > 1 && added !== undefined)
                  switchChief((active === undefined ? chiefs.at(-1)! : added).id);
              },
            });
          }}
        >
          <T>Save</T>
        </Button>
      </DialogFooter>
    </>
  );
}

function ChiefRow(props: {
  readonly chief: Chief;
  readonly taken: ReadonlyArray<string>;
  readonly onChange: (patch: Partial<Chief>) => void;
  readonly onRemove: (() => void) | null;
}) {
  const { chief, onChange } = props;
  const gt = useGT();
  const member = crewById(chief.crew);
  return (
    <li className="flex items-center gap-3 motion-safe:animate-step-in">
      <Popover>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={gt`${{ character: member?.name ?? "" }}. Choose someone else`}
              className="group/crew shrink-0 cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
        >
          <CrewSprite member={member} pose="idle" className="size-20" />
        </PopoverTrigger>
        <PopoverPopup side="bottom" align="start">
          <CastGrid
            cast={EVERYONE.filter(({ id }) => !props.taken.includes(id))}
            selectedId={member?.id}
            onPick={(crew) => onChange({ crew })}
          />
        </PopoverPopup>
      </Popover>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Input
          aria-label={gt`Name`}
          autoComplete="off"
          maxLength={CHIEF_NAME_MAX_CHARS}
          placeholder={gt`Work, Personal, a client…`}
          value={chief.name}
          onChange={(event) => onChange({ name: event.target.value })}
        />
        <ChiefModel
          selection={chief.modelSelection}
          onChange={(modelSelection) => onChange({ modelSelection })}
        />
      </div>
      {props.onRemove === null ? null : (
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={gt`Remove ${{ name: chief.name }}`}
          onClick={props.onRemove}
        >
          <XIcon />
        </Button>
      )}
    </li>
  );
}

/** The account and model its chat, leads and their threads run on. */
function ChiefModel(props: {
  readonly selection: ModelSelection | null;
  readonly onChange: (selection: ModelSelection) => void;
}) {
  const settings = usePrimarySettings();
  const providers = useAtomValue(primaryServerProvidersAtom);
  const environmentId = usePrimaryEnvironmentId();
  const entries = providerInstanceEntriesFor(providers, settings, null);
  const { selection, providerNote } = resolveDefaultModelSettingsPresentation({
    entries,
    providers,
    settings: {
      ...settings,
      defaultModelSelection: props.selection ?? settings.defaultModelSelection,
    },
    projectId: null,
  });
  if (selection === null)
    return (
      <span className="text-sm text-muted-foreground">
        <T>No providers available</T>
      </span>
    );
  const entry = entries.find(({ instanceId }) => instanceId === selection.instanceId);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <ProviderModelPicker
        environmentId={environmentId}
        activeInstanceId={selection.instanceId}
        model={selection.model}
        lockedProvider={null}
        instanceEntries={entries}
        modelOptionsByInstance={getCustomModelOptionsByInstance(
          settings,
          providers,
          selection.instanceId,
          selection.model,
        )}
        triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
        onInstanceModelChange={(instanceId, model) =>
          props.onChange(pickModelSelection(selection, instanceId, model))
        }
      />
      {providerNote === null && entry !== undefined ? (
        <TraitsPicker
          provider={entry.driverKind}
          models={entry.models}
          model={selection.model}
          modelOptions={selection.options ?? []}
          closeOnClick={false}
          allowPromptInjectedEffort={false}
          triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
          onModelOptionsChange={(options) =>
            props.onChange(createModelSelection(selection.instanceId, selection.model, options))
          }
        />
      ) : null}
      {/* Two accounts of one provider look the same but for their name. */}
      <span className="min-w-0 truncate text-xs text-muted-foreground">
        {providerNote ?? entry?.displayName}
      </span>
    </div>
  );
}

/** A project or folder and the chiefs' faces, of which the one who has it is lit. */
function ProjectOwner(props: {
  readonly name: string;
  /** Set for a folder. */
  readonly path?: string;
  readonly chiefs: ReadonlyArray<Chief>;
  /** Undefined for a folder several of them share. */
  readonly owner: Chief | undefined;
  readonly onGive: (chief: Chief) => void;
}) {
  const gt = useGT();
  return (
    <div className="flex min-h-9 items-center gap-2">
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-sm",
          props.path === undefined ? "ps-3 text-muted-foreground" : "font-medium",
        )}
      >
        {props.name}
        {props.path === undefined ? null : (
          <span className="ms-2 text-xs font-normal text-muted-foreground">{props.path}</span>
        )}
      </span>
      {props.chiefs.map((chief) => {
        const member = crewById(chief.crew);
        const has = chief === props.owner;
        return (
          <SharedTooltipTrigger
            key={chief.id}
            label={chief.name}
            render={
              <button
                type="button"
                aria-pressed={has}
                aria-label={gt`Give ${{ project: props.name }} to ${{ chief: chief.name }}`}
                onClick={() => props.onGive(chief)}
                className="group/crew cursor-pointer rounded-full opacity-35 grayscale outline-none transition-[opacity,filter,scale] duration-150 hover:opacity-80 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:opacity-100 aria-pressed:grayscale-0 motion-safe:active:scale-90"
              />
            }
          >
            {member ? <CrewFace member={member} lit className="m-0 size-7" /> : chief.name}
          </SharedTooltipTrigger>
        );
      })}
    </div>
  );
}
