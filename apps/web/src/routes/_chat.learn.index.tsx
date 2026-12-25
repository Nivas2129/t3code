import { createFileRoute } from "@tanstack/react-router";

import { LearnPage } from "../components/learn/LearnPage";

export const Route = createFileRoute("/_chat/learn/")({ component: LearnPage });
