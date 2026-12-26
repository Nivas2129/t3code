/** Where agents find the command that waits for its turn. */
export const jobCommandPath = (stateDir: string) => `${stateDir}/jobs/job`;

const word = (text: string) => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text}'`);

/** What every agent that has a shell should know about this computer before it uses it. */
export function hostNotes(input: {
  readonly platform: NodeJS.Platform;
  readonly shell: string | undefined;
  /** Null when jobs don't take turns here. */
  readonly jobCommand: string | null;
}): string {
  const notes = [
    ...(input.platform === "darwin"
      ? ["- This is macOS: there is no `timeout` command, and `sed -i` needs `''` after it."]
      : []),
    ...(input.shell?.endsWith("zsh")
      ? [
          "- The shell is zsh. A pattern that matches no file ends the whole command, so quote those meant for a program (`--include='*.ts'`) and look before you list with one. `$list` is not split into words, and `status` and `path` are taken.",
        ]
      : []),
    ...(input.platform === "win32"
      ? []
      : [
          "- Never end processes by name (`pkill`, `killall`, `pgrep` into `kill`): that closes the user's own apps and other agents' work. Keep the process id of what you start.",
        ]),
    ...(input.jobCommand === null
      ? []
      : [
          `- Agents of other projects share this computer. Run whatever is heavy (a build, a test suite, type checks of a whole project, installs, containers, benchmarks) through \`${word(input.jobCommand)}\`: it starts the command when it is its turn, passes on its output and exit code, and says why it waits. \`${word(input.jobCommand)} --name "Web tests" npm test\`, or a whole line in quotes: \`${word(input.jobCommand)} 'cd web && npm run build'\`. The wait can be long, so run it in the background. Not for what takes seconds, nor for servers that stay up. Never go around the line, and don't build one of your own.`,
        ]),
  ];
  return notes.length === 0 ? "" : ["<this_computer>", ...notes, "</this_computer>"].join("\n");
}
