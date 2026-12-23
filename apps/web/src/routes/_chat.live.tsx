import { createFileRoute } from "@tanstack/react-router";

import { LivePage } from "../components/live/LivePage";

export const Route = createFileRoute("/_chat/live")({
  validateSearch: (search: Record<string, unknown>): { view?: "day" } =>
    search.view === "day" ? { view: "day" } : {},
  component: LiveRoute,
});

function LiveRoute() {
  return <LivePage view={Route.useSearch().view ?? "now"} />;
}
