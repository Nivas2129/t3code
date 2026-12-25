import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { createFileRoute } from "@tanstack/react-router";

import { LessonPage } from "../components/learn/LessonPage";

export const Route = createFileRoute("/_chat/learn/$threadId")({
  component: function LearnSubjectRoute() {
    const { threadId } = Route.useParams();
    return <LessonPage key={threadId} threadId={ThreadId.make(threadId)} />;
  },
});
