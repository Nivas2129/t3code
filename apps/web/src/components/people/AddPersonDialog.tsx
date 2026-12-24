import { useAtomValue } from "@effect/atom-react";
import { ALLY_NAME_MAX_CHARS, type AllyId } from "@t3tools/contracts/ally";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { CheckIcon, CopyIcon } from "lucide-react";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useState } from "react";

import { crewById, EVERYONE, LEAD_CREW } from "~/components/overview/crew";
import { CastGrid } from "~/components/overview/CrewPicker";
import { CrewSprite } from "~/components/overview/CrewSprite";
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
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Textarea } from "~/components/ui/textarea";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { desktopNetworkAccessStateAtom } from "~/state/desktopNetworkAccess";

import { readInvite } from "./invite";
import { MeetingStage } from "./MeetingStage";
import { peopleIn, useAddPerson, usePeople, usePersonActions } from "./usePeople";

const FALLBACK_COLOR = "var(--foreground)";

/** This app's own address that someone else could reach, if it has one. */
function useOwnAddress(): string {
  const access = Option.getOrNull(AsyncResult.value(useAtomValue(desktopNetworkAccessStateAtom)));
  const endpoints = (access?.advertisedEndpoints ?? []).filter(
    ({ status }) => status !== "unavailable",
  );
  return (
    endpoints.find(({ id }) => id.startsWith("tailscale-magicdns:"))?.httpBaseUrl ??
    endpoints.find(({ id }) => id.startsWith("tailscale-ip:"))?.httpBaseUrl ??
    ""
  );
}

/** Links with one more person: make an invite, or use theirs. */
export function AddPersonDialog() {
  const open = useAddPerson((state) => state.open);
  return (
    <Dialog open={open} onOpenChange={(next) => useAddPerson.setState({ open: next })}>
      {/* What was typed is gone with the dialog; an invite that is out is on the server. */}
      <DialogPopup className="max-w-md">{open ? <AddPerson /> : null}</DialogPopup>
    </Dialog>
  );
}

function AddPerson() {
  const gt = useGT();
  const navigate = useNavigate();
  const list = usePeople();
  const actions = usePersonActions();
  const ownAddress = useOwnAddress();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const [mode, setMode] = useState<"invite" | "join">("invite");
  const [typedName, setName] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [typedRelay, setRelay] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  // Everyone's own chief looks the same, so two of them would be hard to tell apart.
  const [suggested] = useState(() => LEAD_CREW[Math.floor(Math.random() * LEAD_CREW.length)]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  /** The link this dialog waits for. */
  const [awaited, setAwaited] = useState<AllyId | null>(null);

  const pending = list.allies.find((ally) => ally.status === "invited");
  if (awaited === null && pending !== undefined) setAwaited(pending.id);
  const arrived = peopleIn(list).find(({ id }) => id === awaited);
  const linked = arrived?.status === "connected" ? arrived : undefined;
  const refused = arrived?.status === "ended" ? arrived : undefined;
  const invite = readInvite(pasted);

  const name = typedName ?? list.self?.name ?? "";
  const member = crewById(picked ?? list.self?.character ?? suggested?.id);
  const relay = typedRelay ?? list.relayUrl ?? ownAddress;
  const self = { name: name.trim(), character: member?.id ?? "" };
  const theirs = arrived ?? (mode === "join" ? invite : null);
  const them = theirs === null ? undefined : crewById(theirs.character);
  const close = () => useAddPerson.setState({ open: false });
  const act = async (work: Promise<{ readonly allyId: AllyId } | null>) => {
    setBusy(true);
    // A browser asks only while it handles a click. The desktop app needs no permission.
    if (typeof Notification !== "undefined" && Notification.permission === "default")
      void Notification.requestPermission().catch(() => undefined);
    const made = await work;
    setBusy(false);
    if (made === null) return;
    setAwaited(made.allyId);
    setSent((count) => count + 1);
  };

  const stage = (
    <MeetingStage
      linked={linked !== undefined}
      sent={sent}
      them={them}
      colors={[member?.color ?? FALLBACK_COLOR, them?.color ?? member?.color ?? FALLBACK_COLOR]}
      self={
        <Popover>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label={gt`You appear as ${{ character: member?.name ?? "" }}. Choose someone else`}
                className="group/crew relative cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            }
          >
            <CrewSprite
              member={member}
              pose={linked === undefined ? "idle" : "done"}
              className="size-28"
            />
          </PopoverTrigger>
          <PopoverPopup side="bottom" align="start">
            <p className="mb-2 text-sm font-medium">
              <T>How others see your Chief of Staff</T>
            </p>
            <CastGrid cast={EVERYONE} selectedId={member?.id} onPick={setPicked} />
          </PopoverPopup>
        </Popover>
      }
    />
  );

  if (linked !== undefined)
    return (
      <div className="flex flex-col items-center px-6 pt-10 pb-6 text-center">
        {stage}
        <DialogTitle className="mt-5">
          <T>
            You and <Var>{linked.name}</Var> are linked
          </T>
        </DialogTitle>
        <DialogDescription className="mt-1.5 max-w-xs">
          <T>
            Write to each other, or tell your Chief of Staff what to ask. Neither of you can see the
            other's threads or files.
          </T>
        </DialogDescription>
        <Button
          className="mt-5"
          onClick={() => {
            close();
            void navigate({ to: "/people/$allyId", params: { allyId: linked.id } });
          }}
        >
          <T>Say hello</T>
        </Button>
      </div>
    );

  const nameField = (
    <div className="space-y-1.5">
      <Label htmlFor="person-self-name">
        <T>Your name</T>
      </Label>
      <Input
        id="person-self-name"
        autoComplete="off"
        maxLength={ALLY_NAME_MAX_CHARS}
        value={name}
        placeholder={gt`How they know you`}
        onChange={(event) => setName(event.target.value)}
      />
    </div>
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Add a person</T>
        </DialogTitle>
        <DialogDescription>
          <T>
            Your Chief of Staff and theirs can write to each other. Nothing else is shared. Yours
            answers what is safe, changes nothing by itself, and leaves the rest to you.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        {stage}
        {pending !== undefined ? (
          <div className="space-y-3 motion-safe:animate-step-in">
            <div className="flex items-center gap-2 rounded-lg border border-input bg-background p-1.5 ps-3">
              <code className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {pending.code}
              </code>
              <Button
                size="sm"
                onClick={() => {
                  copyToClipboard(pending.code ?? "", undefined);
                  setSent((count) => count + 1);
                }}
              >
                {isCopied ? <CheckIcon /> : <CopyIcon />}
                {isCopied ? <T>Copied</T> : <T>Copy invite</T>}
              </Button>
            </div>
            <p role="status" className="text-sm text-muted-foreground">
              {pending.error !== null ? (
                <T>The mail address does not answer. Trying again.</T>
              ) : (
                <T>
                  Send it to one person. It works once, within 7 days. You can close this; they show
                  up here as soon as they use it.
                </T>
              )}
            </p>
          </div>
        ) : (
          <>
            <ToggleGroup
              className="mx-auto"
              value={[mode]}
              onValueChange={(value) => {
                if (value[0] === "invite" || value[0] === "join") setMode(value[0]);
              }}
            >
              <Toggle value="invite">
                <T>Invite someone</T>
              </Toggle>
              <Toggle value="join">
                <T>I have an invite</T>
              </Toggle>
            </ToggleGroup>
            {mode !== "join" ? null : invite !== null ? (
              <p className="flex items-center justify-center gap-1 text-sm motion-safe:animate-step-in">
                <span role="status">
                  <T>
                    From <Var>{invite.name}</Var>, through <Var>{invite.relay}</Var>
                  </T>
                </span>
                <Button
                  size="xs"
                  variant="ghost-muted"
                  onClick={() => {
                    setAwaited(null);
                    setPasted("");
                  }}
                >
                  <T>Use another</T>
                </Button>
              </p>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="person-invite">
                  <T>Their invite</T>
                </Label>
                <Textarea
                  id="person-invite"
                  rows={2}
                  autoFocus
                  placeholder="chief-invite-…"
                  value={pasted}
                  aria-invalid={pasted.trim() !== ""}
                  onChange={(event) => setPasted(event.target.value)}
                />
                <p role="status" className="text-xs text-muted-foreground">
                  {pasted.trim() !== "" ? (
                    <T>That is not a whole invite. Copy it again, from start to end.</T>
                  ) : (
                    <T>Paste the message they sent you.</T>
                  )}
                </p>
              </div>
            )}
            {nameField}
            {mode === "invite" ? (
              <div className="space-y-1.5">
                <Label htmlFor="person-relay">
                  <T>Mail goes through</T>
                </Label>
                <Input
                  id="person-relay"
                  autoComplete="off"
                  spellCheck={false}
                  value={relay}
                  placeholder="https://"
                  onChange={(event) => setRelay(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  <T>
                    An address both of you can reach: this Mac's Tailscale address, or a mail relay
                    you host. It passes on sealed messages and cannot read them.
                  </T>
                </p>
              </div>
            ) : null}
          </>
        )}
      </DialogPanel>
      <DialogFooter>
        {pending !== undefined ? (
          <>
            <Button
              variant="ghost-muted"
              onClick={() => {
                setAwaited(null);
                void actions.remove({ allyId: pending.id });
              }}
            >
              <T>Take the invite back</T>
            </Button>
            <Button variant="outline" onClick={close}>
              <T context="button, closes the dialog">Done</T>
            </Button>
          </>
        ) : mode === "invite" ? (
          <Button
            disabled={busy || self.name === "" || relay.trim() === ""}
            onClick={() => void act(actions.invite({ self, relayUrl: relay }))}
          >
            <T>Create invite</T>
          </Button>
        ) : refused !== undefined ? (
          <p role="status" className="me-auto self-center text-sm text-warning-foreground">
            <T>
              This invite is no longer good. Ask <Var>{refused.name}</Var> for a new one.
            </T>
          </p>
        ) : arrived !== undefined ? (
          <p role="status" className="me-auto self-center text-sm text-muted-foreground">
            <T>
              Waiting for <Var>{arrived.name}</Var>'s app to answer
            </T>
          </p>
        ) : (
          <Button
            disabled={busy || self.name === "" || invite === null}
            onClick={() => void act(actions.join({ self, code: pasted }))}
          >
            <T context="button, uses an invite">Join</T>
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
