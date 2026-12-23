import { T, useGT } from "gt-react";
import { Undo2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/button";

const UNDO_WINDOW_MS = 2_500;

export interface ReplyChip {
  /** What is sent. */
  readonly text: string;
  readonly label?: string;
  readonly hint?: string | undefined;
  readonly recommended?: boolean;
}

/** Replies that need no typing. A tap sends after a moment in which a second tap takes it back. */
export function ReplyChips(props: {
  readonly replies: ReadonlyArray<ReplyChip>;
  readonly threadTitle: string;
  readonly onSend: (text: string) => void;
}) {
  const gt = useGT();
  const [armed, setArmed] = useState<string | null>(null);
  const pending = useRef<{ readonly timer: number; readonly send: () => void } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns a timer until unmount.
  useEffect(
    // Leaving the page is not a second thought, so what was tapped still goes out.
    () => () => {
      if (pending.current === null) return;
      window.clearTimeout(pending.current.timer);
      pending.current.send();
    },
    [],
  );
  const disarm = () => {
    if (pending.current !== null) window.clearTimeout(pending.current.timer);
    pending.current = null;
    setArmed(null);
  };
  const arm = (text: string) => {
    disarm();
    const { onSend } = props;
    const send = () => onSend(text);
    pending.current = {
      send,
      timer: window.setTimeout(() => {
        pending.current = null;
        setArmed(null);
        send();
      }, UNDO_WINDOW_MS),
    };
    setArmed(text);
  };
  return (
    <div
      role="group"
      aria-label={gt`Reply to ${{ thread: props.threadTitle }}`}
      className="flex flex-wrap items-center gap-1.5"
    >
      {props.replies.map(({ text, label, hint, recommended }) => {
        return armed === text ? (
          <span key={text} className="relative overflow-hidden rounded-full">
            <span
              aria-hidden
              className="undo-countdown absolute inset-0 bg-primary/25"
              style={{ "--undo-window": `${UNDO_WINDOW_MS}ms` } as React.CSSProperties}
            />
            <Button size="sm-pill" variant="outline" onClick={disarm}>
              <Undo2Icon />
              <T>Undo</T>
            </Button>
          </span>
        ) : (
          <Button
            key={text}
            size="sm-pill"
            variant={recommended ? "default" : "outline"}
            disabled={armed !== null}
            title={hint ?? text}
            onClick={() => arm(text)}
          >
            <span className="max-w-44 truncate sm:max-w-72" dir="auto">
              {label ?? text.charAt(0).toUpperCase() + text.slice(1)}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
