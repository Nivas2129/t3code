import { createFileRoute } from "@tanstack/react-router";

import { PersonPage } from "../components/people/PersonPage";

export const Route = createFileRoute("/_chat/people/$allyId")({
  component: function PersonRoute() {
    return <PersonPage allyId={Route.useParams().allyId} />;
  },
});
