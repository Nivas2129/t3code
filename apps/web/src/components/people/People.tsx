import { useNavigate, useParams } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { crewById } from "~/components/overview/crew";
import { CrewFace } from "~/components/overview/CrewSprite";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useStableCallback } from "~/hooks/useStableCallback";

import { AddPersonDialog } from "./AddPersonDialog";
import { peopleIn, type Person, usePeople } from "./usePeople";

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

/**
 * What passed between the user, their chief and someone else that the user should hear of. Not
 * under the settings for threads, which are off by default: a person expects to be noticed.
 */
function News(props: { readonly people: ReadonlyArray<Person> }) {
  const gt = useGT();
  const navigate = useNavigate();
  const here = useParams({ strict: false }) as { readonly allyId?: string };
  const news = props.people.flatMap((person) =>
    person.messages
      .filter(({ state }) => state === "waiting" || state === "handed" || state === "held")
      .map((message) => ({ person, message })),
  );
  const [seen] = useState(() => new Set(news.map(({ message }) => message.id)));
  const tell = useStableCallback((_ids: string) => {
    for (const { person, message } of news) {
      if (seen.has(message.id)) continue;
      seen.add(message.id);
      const away = document.visibilityState !== "visible" || !document.hasFocus();
      if (!away && here.allyId === person.id) continue;
      const title =
        message.state === "held"
          ? gt`Your Chief wants to write to ${{ name: person.name }}. Allow it?`
          : message.state === "handed"
            ? gt`${{ name: person.name }} wrote, and your Chief has it`
            : gt`${{ name: person.name }} wrote to you`;
      // What was held may be private, and a notification stays on the screen of a locked computer.
      const body = message.state === "held" ? (message.note ?? "") : message.text.slice(0, 160);
      const open = () => void navigate({ to: "/people/$allyId", params: { allyId: person.id } });
      if (!away) {
        const member = crewById(person.character);
        const toastId = toastManager.add(
          stackedThreadToast({
            type: "info",
            title,
            description: body,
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
        continue;
      }
      if (typeof Notification === "undefined" || Notification.permission !== "granted") continue;
      try {
        const notification = new Notification(title, { body, tag: `person-${message.id}` });
        notification.addEventListener("click", () => {
          notification.close();
          window.focus();
          void window.desktopBridge?.revealWindow().catch(() => undefined);
          open();
        });
      } catch {
        // Some browsers expose Notification but reject desktop presentation.
      }
    }
  });
  const ids = news.map(({ message }) => message.id).join();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a message that arrived is announced outside React, once.
  useEffect(() => {
    tell(ids);
  }, [ids, tell]);
  return null;
}
