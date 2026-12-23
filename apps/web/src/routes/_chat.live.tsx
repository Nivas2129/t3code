import { createFileRoute } from "@tanstack/react-router";

import { LivePage } from "../components/live/LivePage";

export const Route = createFileRoute("/_chat/live")({ component: LivePage });
