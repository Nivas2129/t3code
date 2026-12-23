import { LinkFavicons } from "~/components/chat/MarkdownExternalLink";
import ChatMarkdown from "~/components/ChatMarkdown";
import { cn } from "~/lib/utils";

/** What a person wrote. Nothing loads by itself, which would tell its server who read this and when,
 * and their file paths are not links: they name files on another machine. */
export function PersonWords(props: { readonly text: string; readonly className?: string }) {
  return (
    <LinkFavicons value={false}>
      <ChatMarkdown
        text={props.text.replace(/!+\[/g, "[")}
        cwd={undefined}
        lineBreaks
        parseRawHtml={false}
        sourceControlContent
        className={cn("text-sm", props.className)}
      />
    </LinkFavicons>
  );
}
