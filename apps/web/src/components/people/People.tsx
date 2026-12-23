import { useNavigate, useParams } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { crewById } from "~/components/overview/crew";
import { CrewFace } from "~/components/overview/CrewSprite";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useClientSettings } from "~/hooks/useSettings";
import { useStableCallback } from "~/hooks/useStableCallback";
import { hasDesktopNotifications } from "~/threadNotifications";

import { AddPersonDialog } from "./AddPersonDialog";
import { peopleIn, type Person, usePeople, waitingFrom } from "./usePeople";

/** The parts of People that are there on every page: the dialog, and word of new messages. */
export function People() {
  const list = usePeople();
  return (
    <>
      <AddPersonDialog />
      {/* Remounted once the list is here, so what already waited is no news. */}
      <News key={list.self === null ? "empty" : "list"} people={peopleIn(list)} />
    </>
  );
}

function News(props: { readonly people: ReadonlyArray<Person> }) {
  const gt = useGT();
  const navigate = useNavigate();
  const mode = useClientSettings((settings) => settings.notificationMode);
  const inApp = useClientSettings((settings) => settings.inAppNotificationsEnabled);
  const here = useParams({ strict: false }) as { readonly allyId?: string };
  const newest = props.people
    .flatMap((person) => waitingFrom(person).map((message) => ({ person, message })))
    .toSorted((left, right) => left.message.createdAt.localeCompare(right.message.createdAt))
    .at(-1);
  const id = newest?.message.id;
  const [seen] = useState(() => new Set(id === undefined ? [] : [id]));
  const tell = useStableCallback((messageId: string | undefined) => {
    if (newest === undefined || messageId === undefined || seen.has(messageId)) return;
    seen.add(messageId);
    const { person, message } = newest;
    const away = document.visibilityState !== "visible" || !document.hasFocus();
    const title = gt`${{ name: person.name }} wrote to you`;
    const open = () => void navigate({ to: "/people/$allyId", params: { allyId: person.id } });
    if (!away && here.allyId === person.id) return;
    if (!away) {
      if (!inApp) return;
      const member = crewById(person.character);
      const toastId = toastManager.add(
        stackedThreadToast({
          type: "info",
          title,
          description: message.text.slice(0, 160),
          data: {
            leadingIcon: member ? <CrewFace member={member} lit className="m-0 size-5" /> : null,
          },
          actionProps: {
            children: gt`Open`,
            onClick: () => {
              toastManager.close(toastId);
              open();
            },
          },
        }),
      );
      return;
    }
    if (
      !hasDesktopNotifications(mode) ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    try {
      const notification = new Notification(title, {
        body: message.text.slice(0, 160),
        tag: `person-${message.id}`,
      });
      notification.addEventListener("click", () => {
        notification.close();
        window.focus();
        void window.desktopBridge?.revealWindow().catch(() => undefined);
        open();
      });
    } catch {
      // Some browsers expose Notification but reject desktop presentation.
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a message that arrived is announced outside React, once.
  useEffect(() => {
    tell(id);
  }, [id, tell]);
  return null;
}
