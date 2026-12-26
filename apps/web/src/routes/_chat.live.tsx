import { createFileRoute } from "@tanstack/react-router";

import { LivePage } from "../components/live/LivePage";

export const Route = createFileRoute("/_chat/live")({
  validateSearch: (search: Record<string, unknown>): { view?: "watch" | "day" } =>
    search.view === "day" || search.view === "watch" ? { view: search.view } : {},
  component: LiveRoute,
});

function LiveRoute() {
  return <LivePage view={Route.useSearch().view ?? "jobs"} />;
}
