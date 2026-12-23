import ChatMarkdown from "~/components/ChatMarkdown";
import { cn } from "~/lib/utils";

/** What a person wrote. Their images stay links: loading one would tell its server who read this. */
export function PersonWords(props: { readonly text: string; readonly className?: string }) {
  return (
    <ChatMarkdown
      text={props.text.replaceAll("![", "[")}
      cwd={undefined}
      lineBreaks
      parseRawHtml={false}
      className={cn("text-sm", props.className)}
    />
  );
}
