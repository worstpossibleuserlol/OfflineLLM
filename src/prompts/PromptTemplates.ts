import Mustache from 'mustache';
import type { ChatMessage } from '../engine/types';

export type PromptParameterType = 'text' | 'select' | 'combobox';
export type PromptParameterDefinition = {
  key: string;
  type: PromptParameterType;
  label: string;
  required: boolean;
  placeholder?: string;
  description?: string;
  options?: string[];
};
export type ParsedPromptTemplate = {
  cleanSystemPrompt: string;
  parameterSchema: PromptParameterDefinition[];
  defaultParameters: Record<string, string>;
};
type SchemaEntry = {
  type?: unknown;
  label?: unknown;
  required?: unknown;
  placeholder?: unknown;
  description?: unknown;
  default?: unknown;
  options?: unknown;
};
const schemaPattern =
  /\{\{!\s*json-schema-start\s*([\s\S]*?)\s*json-schema-end\s*\}\}/;

function asSchema(value: unknown): Record<string, SchemaEntry> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, SchemaEntry>
    : null;
}
function cleanTemplate(template: string): string {
  return template.replace(
    /\{\{!\s*json-schema-start\s*[\s\S]*?\s*json-schema-end\s*\}\}/g,
    '',
  ).trim();
}

/** Parses PocketPal-compatible prompt-parameter comments without importing Pal UI code. */
export function parsePromptTemplate(template: string): ParsedPromptTemplate {
  if (typeof template !== 'string' || !template.trim()) {
    return { cleanSystemPrompt: '', parameterSchema: [], defaultParameters: {} };
  }
  const match = template.match(schemaPattern);
  let schema: Record<string, SchemaEntry> | null = null;
  if (match?.[1]) {
    try { schema = asSchema(JSON.parse(match[1].trim())); }
    catch { throw new Error('Prompt template contains invalid JSON parameter metadata.'); }
  }

  const parameterSchema: PromptParameterDefinition[] = [];
  const defaultParameters: Record<string, string> = {};
  for (const [key, definition] of Object.entries(schema ?? {})) {
    if (!definition || typeof definition !== 'object') continue;
    const type: PromptParameterType =
      definition.type === 'select' || definition.type === 'combobox'
        ? definition.type
        : 'text';
    const options = Array.isArray(definition.options)
      ? definition.options.filter((value): value is string => typeof value === 'string')
      : undefined;
    parameterSchema.push({
      key,
      type,
      label: typeof definition.label === 'string' ? definition.label : key,
      required: definition.required === true,
      ...(typeof definition.placeholder === 'string' ? { placeholder: definition.placeholder } : {}),
      ...(typeof definition.description === 'string' ? { description: definition.description } : {}),
      ...(options ? { options } : {}),
    });
    defaultParameters[key] =
      definition.default === undefined || definition.default === null
        ? ''
        : String(definition.default);
  }
  return { cleanSystemPrompt: cleanTemplate(template), parameterSchema, defaultParameters };
}

function normalizeParameter(value: unknown): string | string[] {
  if (value === null || value === undefined) return '';
  if (value === '{{datetime}}') return new Date().toLocaleString();
  if (Array.isArray(value)) return value.map(String).join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function renderPromptTemplate(
  template: string,
  parameters: Record<string, unknown> = {},
): string {
  if (!template) return '';
  const normalized: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(parameters)) {
    normalized[key] = normalizeParameter(value);
  }
  return Mustache.render(template, normalized, {}, {
    escape: (value: string) => value,
  });
}

export type PromptSource = {
  systemPrompt?: string | null;
  parameters?: Record<string, unknown>;
};

export function resolveSystemPrompt(
  pal?: PromptSource | null,
  modelTemplatePrompt?: string | null,
): string {
  if (pal?.systemPrompt?.trim()) {
    return renderPromptTemplate(pal.systemPrompt, pal.parameters ?? {});
  }
  return modelTemplatePrompt?.trim() ?? '';
}

/** Folds all system fragments into one leading system message for strict templates. */
export function assembleChatMessages(
  inputMessages: ChatMessage[],
  systemPromptFragments: string[] = [],
): ChatMessage[] {
  const originalSystem = inputMessages
    .filter((message) => message.role === 'system')
    .map((message) => message.content);
  const following = inputMessages.filter((message) => message.role !== 'system');
  const parts = [...originalSystem, ...systemPromptFragments]
    .filter((part) => part.trim().length > 0);

  return [
    ...(parts.length ? [{ role: 'system' as const, content: parts.join('\n\n') }] : []),
    ...following,
  ];
}
