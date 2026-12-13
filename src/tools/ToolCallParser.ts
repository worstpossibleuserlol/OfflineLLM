import type { ParsedToolCall } from '../engine/types';

export type RawModelToolCall = {
  id?: string;
  function: { name: string; arguments: string };
};

/**
 * Parse model-requested function arguments. This does not execute the tool.
 * The host must allow-list names, validate schemas, and obtain approval before
 * invoking an external or state-changing action.
 */
export function parseModelToolCalls(calls: RawModelToolCall[]): ParsedToolCall[] {
  return calls.map((call, index) => {
    const name = call.function?.name;
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error(`Tool call ${index + 1} has no function name.`);
    }
    let parsed: unknown;
    try { parsed = JSON.parse(call.function.arguments); }
    catch { throw new Error(`Tool call "${name}" returned invalid JSON arguments.`); }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error(`Tool call "${name}" arguments must be a JSON object.`);
    }
    return {
      ...(call.id ? { id: call.id } : {}),
      name,
      arguments: parsed as Record<string, unknown>,
    };
  });
}
