import type { PromptHabit } from "@t3tools/contracts/project";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

const LOOKBACK_MS = 60 * 24 * 60 * 60_000;
const MAX_LENGTH = 280;
const MIN_THREADS = 3;
const MAX_PER_KIND = 6;

const LINK = /https?:\/\/\S+/g;
const FILLER = new Set(
  "a an and at can could do for hey hi i in is it its just kindly me my now of ok okay on once our please pls so that the then these they this to too we with you your".split(
    " ",
  ),
);
/** Answers and nudges: saving them would save nobody anything. */
const ACKNOWLEDGEMENTS = new Set(
  "check clear compact continue done eta fine go good great hello implement next no nope plan progress proceed resume right running status stop sure test thanks try update updates what whats working yeah yep yes".split(
    " ",
  ),
);
/** Anything that looks like a credential never leaves the message it was typed in. */
const SECRET =
  /\b(?=[\w+/=-]*\d)(?=[\w+/=-]*[a-z])[\w+/=-]{24,}\b|(?:password|secret|token|api.?key)\s*[:=]/i;

export interface PromptHabitRow {
  readonly threadId: string;
  readonly text: string;
}

const wordsOf = (template: string) =>
  template
    .toLowerCase()
    .replace(/['’]/g, "")
    .match(/\{\w+\}|\$?[\p{L}\p{N}_:-]+/gu) ?? [];

/**
 * Groups messages that say the same thing in other words or about another link or number.
 * ponytail: matches on the set of meaningful words, so a reworded request counts apart;
 * embeddings would join those at the cost of a model call.
 */
export function minePromptHabits(rows: ReadonlyArray<PromptHabitRow>): Array<PromptHabit> {
  const groups = new Map<
    string,
    { readonly wordings: Map<string, number>; readonly threads: Set<string>; count: number }
  >();
  for (const row of rows) {
    const text = row.text.trim();
    // A slash command acts on the session, a bracket opens a client's own placeholder, and longer
    // messages are one of a kind.
    if (text.length > MAX_LENGTH || /^[/[]/.test(text) || text.includes("\n\n")) continue;
    const template = text
      .replace(LINK, "{link}")
      .replace(/#?\b\d{2,}\b/g, "{number}")
      .replace(/\s+/g, " ");
    if (SECRET.test(template)) continue;
    const meaningful = wordsOf(template).filter((word) => !FILLER.has(word));
    if (meaningful.every((word) => ACKNOWLEDGEMENTS.has(word))) continue;
    const key = [...new Set(meaningful)].sort().join(" ");
    let group = groups.get(key);
    if (group === undefined) {
      group = { wordings: new Map(), threads: new Set(), count: 0 };
      groups.set(key, group);
    }
    group.count += 1;
    group.threads.add(row.threadId);
    group.wordings.set(template, (group.wordings.get(template) ?? 0) + 1);
  }
  const habits = [...groups.entries()]
    .filter(([, group]) => group.threads.size >= MIN_THREADS)
    .map(([key, group]): PromptHabit => {
      const [text] = [...group.wordings].reduce((best, next) => (next[1] > best[1] ? next : best));
      const standsAlone = /[{$]/.test(key) || key.split(" ").length >= 5;
      return {
        text,
        count: group.count,
        threads: group.threads.size,
        kind: standsAlone ? "play" : "reply",
      };
    })
    .filter((habit) => habit.text !== "{link}" && habit.text !== "{number}")
    .sort((left, right) => right.threads - left.threads || right.count - left.count);
  const top = (kind: PromptHabit["kind"]) =>
    habits.filter((habit) => habit.kind === kind).slice(0, MAX_PER_KIND);
  return [...top("play"), ...top("reply")];
}

/** The user's own messages of the last two months. Nothing is stored or sent to a model. */
export const readPromptHabits = Effect.fn("PromptHabits.read")(function* (
  sql: SqlClient.SqlClient,
) {
  const since = DateTime.formatIso(
    DateTime.makeUnsafe((yield* Clock.currentTimeMillis) - LOOKBACK_MS),
  );
  const rows = yield* SqlSchema.findAll({
    Request: Schema.String,
    Result: Schema.Struct({ threadId: Schema.String, text: Schema.String }),
    execute: (cutoff) => sql`
      SELECT thread_id AS "threadId", json_extract(payload_json, '$.text') AS text
      FROM orchestration_v2_projection_messages
      WHERE role = 'user'
        AND updated_at > ${cutoff}
        AND length(payload_json) < 4000
        AND COALESCE(json_extract(payload_json, '$.createdBy'), 'user') = 'user'
        AND json_extract(payload_json, '$.scheduledTaskId') IS NULL
        AND json_type(payload_json, '$.text') = 'text'
    `,
  })(since);
  return { habits: minePromptHabits(rows) };
});
