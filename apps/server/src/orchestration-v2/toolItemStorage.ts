import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { limitCommandOutput } from "@t3tools/provider-core/server/handoffBudget";
import { MCP_APP_OUTPUT_KEY } from "@t3tools/shared/mcpApp";
import { quietOutcome } from "@t3tools/shared/quietOutcome";
import {
  commandIndicatesFailure,
  compactDynamicToolOutput,
  readToolOutputImage,
} from "@t3tools/shared/toolOutput";
import * as Predicate from "effect/Predicate";

type ToolItem = Extract<
  OrchestrationV2TurnItem,
  { readonly type: "command_execution" | "dynamic_tool" }
>;

/** `compactDynamicToolOutput` parses results up to this size, so a shorter one must stay valid JSON. */
const MAX_STORED_TEXT_LENGTH = 128 * 1024;
const MAX_EXPIRED_INPUT_LENGTH = 4 * 1024;
const REMOVED_MARKER_LENGTH = 64;
const MAX_DEPTH = 32;
const MISSING_FILE = /^(?:Error: )?(?:<\w+>)?File does not exist/;

/** Keeps both ends: a command's verdict is last. The result fits `max`, so capping twice is a no-op. */
function keepEnds(text: string, max: number): string {
  if (text.length <= max) return text;
  const side = Math.floor((max - REMOVED_MARKER_LENGTH) / 2);
  const head = text.slice(0, side).replace(/[\uD800-\uDBFF]$/u, "");
  const tail = text.slice(-side).replace(/^[\uDC00-\uDFFF]/u, "");
  return `${head}\n[${text.length - head.length - tail.length} characters removed]\n${tail}`;
}

/** Caps each string inside a tool value and keeps its JSON shape. Half an image is useless, so images stay whole. */
function capStrings(value: unknown, max: number, depth = 0): unknown {
  if (depth > MAX_DEPTH) return value;
  if (typeof value === "string") return keepEnds(value, max);
  if (Array.isArray(value)) {
    const capped = value.map((entry) => capStrings(entry, max, depth + 1));
    return capped.some((entry, index) => entry !== value[index]) ? capped : value;
  }
  if (!Predicate.isObject(value) || readToolOutputImage(value) !== null) return value;
  const entries = Object.entries(value);
  const capped = entries.map(([key, entry]) => [key, capStrings(entry, max, depth + 1)] as const);
  return capped.some(([, entry], index) => entry !== entries[index]![1])
    ? Object.fromEntries(capped)
    : value;
}

/** Bounds what one tool call can add to the database. */
export function capToolItemForStorage(item: OrchestrationV2TurnItem): OrchestrationV2TurnItem {
  switch (item.type) {
    case "command_execution": {
      const input = keepEnds(item.input, MAX_STORED_TEXT_LENGTH);
      const output =
        item.output === undefined ? undefined : keepEnds(item.output, MAX_STORED_TEXT_LENGTH);
      return input === item.input && output === item.output
        ? item
        : { ...item, input, ...(output === undefined ? {} : { output }) };
    }
    case "dynamic_tool": {
      // An MCP app's frame receives its call's exact arguments and result.
      if (Predicate.hasProperty(item.output, MCP_APP_OUTPUT_KEY)) return item;
      const input = capStrings(item.input, MAX_STORED_TEXT_LENGTH);
      const output = capStrings(item.output, MAX_STORED_TEXT_LENGTH);
      return input === item.input && output === item.output ? item : { ...item, input, output };
    }
    default:
      return item;
  }
}

/** The words of a result, whether plain, in text blocks or wrapped with its content. */
function resultText(output: unknown): string {
  if (typeof output === "string") return output;
  if (Array.isArray(output)) return output.map(resultText).join("\n");
  if (!Predicate.isObject(output)) return "";
  return resultText(output.text ?? output.content ?? output.result);
}

/** Marks `kept`, which may lack the output, when `item` was reported as failed without a fault. */
export function withQuietOutcome<T extends OrchestrationV2TurnItem>(
  item: OrchestrationV2TurnItem,
  kept: T,
): T {
  if (item.quietOutcome !== undefined) return kept;
  if (item.type !== "command_execution" && item.type !== "dynamic_tool") return kept;
  if (
    item.status !== "failed" &&
    !(item.type === "command_execution" && item.status === "completed" && item.exitCode === 1)
  )
    return kept;
  const output = resultText(item.output);
  const quiet =
    item.type === "command_execution"
      ? quietOutcome({ command: item.input, exitCode: item.exitCode, output })
      : (quietOutcome({ output }) ??
        (item.toolName === "Read" && MISSING_FILE.test(output) ? "nothing" : null));
  return quiet === null ? kept : { ...kept, quietOutcome: quiet };
}

/** What a tool call keeps once its thread compacted past it: the call, and how the call ended. */
export function expireToolItemOutput(item: ToolItem): ToolItem {
  if (item.type === "command_execution") {
    const limited = limitCommandOutput(item);
    return withQuietOutcome(item, {
      ...item,
      ...(limited.type === "command_execution" && limited.output !== undefined
        ? { output: limited.output }
        : {}),
      input: keepEnds(item.input, MAX_EXPIRED_INPUT_LENGTH),
      ...(item.exitCode === undefined && commandIndicatesFailure(item)
        ? { outputIndicatesFailure: true }
        : {}),
    });
  }
  const { output: _output, ...call } = item;
  // Timeline summaries and links read this form.
  const output = compactDynamicToolOutput(item.output, item.toolName);
  return withQuietOutcome(item, {
    ...call,
    input: capStrings(item.input, MAX_EXPIRED_INPUT_LENGTH),
    ...(output === undefined ? {} : { output }),
    outputExpired: true,
  });
}
