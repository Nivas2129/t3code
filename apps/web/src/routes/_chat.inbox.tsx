import { createFileRoute } from "@tanstack/react-router";

import { InboxPage } from "../components/inbox/InboxPage";

export const Route = createFileRoute("/_chat/inbox")({
  /** `thread` is the item to start on, as when the Overview sends you here to answer it. */
  validateSearch: (search: Record<string, unknown>): { thread?: string } =>
    typeof search.thread === "string" ? { thread: search.thread } : {},
  component: InboxRoute,
});

function InboxRoute() {
  const { thread } = Route.useSearch();
  return <InboxPage key={thread} startAt={thread} />;
}
