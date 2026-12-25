import type { LearnLanguage } from "@t3tools/contracts/learn";
import { Editor, type EditorFactory, type EditorOptions } from "@pierre/diffs/edit";
import { EditProvider, File, Virtualizer } from "@pierre/diffs/react";
import { useState } from "react";

import { useTheme } from "~/hooks/useTheme";
import { useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";

const FILE_NAME = {
  python: "solution.py",
  javascript: "solution.js",
  typescript: "solution.ts",
  c: "solution.c",
  cpp: "solution.cpp",
  go: "solution.go",
  rust: "solution.rs",
} satisfies Record<LearnLanguage, string>;

const LINE_PX = 20;
const MIN_LINES = 9;
const MAX_LINES = 26;

const createEditor: EditorFactory<undefined, undefined> = (type, options, key) =>
  new Editor(type, options, key);
const EDITOR_OPTIONS: EditorOptions<"file", undefined, undefined> = {};

/** A small code editor. It keeps what is typed; remount it to put other code in. */
export function CodeField(props: {
  readonly id: string;
  readonly language: LearnLanguage;
  readonly code: string;
  readonly onChange: (code: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const theme = useDiffThemeName(resolvedTheme);
  const [file] = useState(() => ({
    name: FILE_NAME[props.language],
    contents: props.code,
    cacheKey: `learn:${props.id}:${props.code.length}`,
  }));
  const lines = props.code.split("\n").length + 1;
  return (
    <EditProvider createEditor={createEditor}>
      <Virtualizer className="overflow-auto" config={{ overscrollSize: 400 }}>
        <div style={{ height: Math.min(MAX_LINES, Math.max(MIN_LINES, lines)) * LINE_PX }}>
          <File
            file={file}
            edit
            editorOptions={EDITOR_OPTIONS}
            onEditChange={({ file: edited }) => props.onChange(edited.contents)}
            options={{
              disableFileHeader: true,
              overflow: "scroll",
              theme,
              themeType: resolvedTheme,
              preferredHighlighter: PREFERRED_HIGHLIGHTER,
            }}
            className="min-h-full"
          />
        </div>
      </Virtualizer>
    </EditProvider>
  );
}
