import type { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { type Chief, chiefOfProject } from "@t3tools/contracts/settings";

/** Whom an assignment goes to: the project's lead, or the chief `chiefId` when it is that one's. */
export function assignmentRoute(input: {
  readonly all: ReadonlyArray<Chief>;
  /** The chief that assigns, when the user has several. */
  readonly own: Chief | undefined;
  readonly projectId: ProjectId;
  readonly callerId: ThreadId | undefined;
  readonly message: string;
  /** It comes from another person and the user has not seen it. */
  readonly unseen: boolean;
}): {
  readonly chiefId?: string;
  readonly modelSelection?: ModelSelection | undefined;
  readonly message: string;
} {
  const { own, callerId, message } = input;
  const other = chiefOfProject(input.all, input.projectId);
  const isOthers = own !== undefined && other !== undefined && other !== own;
  // What the user has not seen goes to the lead with its limits; another chief would not have them.
  if (isOthers && !input.unseen)
    return {
      chiefId: other.id,
      message: `${message}\n\n(From ${own.name}, the user's other Chief of Staff, for your project ${input.projectId}. Handle it as if the user had asked you, and tell the user here how it ends. Only if it asks for an answer back, also send that with t3_thread_send to threadId ${callerId}.)`,
    };
  return {
    modelSelection: isOthers ? (other.modelSelection ?? undefined) : undefined,
    message:
      callerId === undefined
        ? message
        : `${message}\n\n(When it is finished or stuck, report the outcome by calling t3_thread_send yourself with threadId ${callerId}.)`,
  };
}
