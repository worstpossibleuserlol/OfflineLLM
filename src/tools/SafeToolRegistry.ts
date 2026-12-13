import type { ParsedToolCall } from '../engine/types';

export type ToolPropertyType = 'string' | 'number' | 'integer' | 'boolean';
export type ToolPropertySchema = {
  type: ToolPropertyType;
  enum?: Array<string | number | boolean>;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
};
export type ToolObjectSchema = {
  type: 'object';
  properties: Record<string, ToolPropertySchema>;
  required?: string[];
  additionalProperties?: boolean;
};
export type SafeToolDefinition = {
  name: string;
  description: string;
  parameters: ToolObjectSchema;
  /** Defaults to true. Only trusted, non-mutating tools should disable approval. */
  requiresApproval?: boolean;
};
export type ToolHandler = (args: Record<string, unknown>) => Promise<unknown> | unknown;

type RegisteredTool = { definition: SafeToolDefinition; handler: ToolHandler };

function validateDefinition(definition: SafeToolDefinition): void {
  if (!/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/.test(definition.name)) {
    throw new Error('Tool name must be 1 to 64 safe identifier characters.');
  }
  if (!definition.description.trim() || definition.description.length > 1000) {
    throw new Error('Tool description must contain 1 to 1,000 characters.');
  }
  if (definition.parameters.type !== 'object' ||
      typeof definition.parameters.properties !== 'object' ||
      definition.parameters.properties === null ||
      Object.keys(definition.parameters.properties).length > 32) {
    throw new Error('Tool parameters must be a JSON object schema with at most 32 properties.');
  }
  const names = new Set(Object.keys(definition.parameters.properties));
  for (const required of definition.parameters.required ?? []) {
    if (!names.has(required)) throw new Error(`Required tool property "${required}" is not defined.`);
  }
  for (const [name, schema] of Object.entries(definition.parameters.properties)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(name) ||
        !['string', 'number', 'integer', 'boolean'].includes(schema.type)) {
      throw new Error(`Tool property "${name}" has an unsupported schema.`);
    }
    if (schema.minLength !== undefined && (!Number.isInteger(schema.minLength) || schema.minLength < 0)) {
      throw new Error(`Tool property "${name}" has an invalid minLength.`);
    }
    if (schema.maxLength !== undefined && (!Number.isInteger(schema.maxLength) || schema.maxLength < 0)) {
      throw new Error(`Tool property "${name}" has an invalid maxLength.`);
    }
    if (schema.minimum !== undefined && !Number.isFinite(schema.minimum)) {
      throw new Error(`Tool property "${name}" has an invalid minimum.`);
    }
    if (schema.maximum !== undefined && !Number.isFinite(schema.maximum)) {
      throw new Error(`Tool property "${name}" has an invalid maximum.`);
    }
    if (schema.enum && (!Array.isArray(schema.enum) || schema.enum.length > 100)) {
      throw new Error(`Tool property "${name}" has an invalid enum.`);
    }
  }
}

function validateArguments(
  schema: ToolObjectSchema,
  args: Record<string, unknown>,
): Record<string, unknown> {
  const properties = schema.properties;
  const required = schema.required ?? [];
  for (const key of required) {
    if (!(key in args)) throw new Error(`Missing required tool argument: ${key}`);
  }
  if (schema.additionalProperties !== true) {
    for (const key of Object.keys(args)) {
      if (!(key in properties)) throw new Error(`Unexpected tool argument: ${key}`);
    }
  }
  for (const [key, value] of Object.entries(args)) {
    const property = properties[key];
    if (!property) continue;
    const validType = property.type === 'string' ? typeof value === 'string' :
      property.type === 'number' ? typeof value === 'number' && Number.isFinite(value) :
      property.type === 'integer' ? typeof value === 'number' && Number.isInteger(value) :
      typeof value === 'boolean';
    if (!validType) throw new Error(`Tool argument "${key}" must be ${property.type}.`);
    if (typeof value === 'string') {
      if (property.minLength !== undefined && value.length < property.minLength) {
        throw new Error(`Tool argument "${key}" is too short.`);
      }
      if (property.maxLength !== undefined && value.length > property.maxLength) {
        throw new Error(`Tool argument "${key}" is too long.`);
      }
    }
    if (typeof value === 'number') {
      if (property.minimum !== undefined && value < property.minimum) {
        throw new Error(`Tool argument "${key}" is below its minimum.`);
      }
      if (property.maximum !== undefined && value > property.maximum) {
        throw new Error(`Tool argument "${key}" is above its maximum.`);
      }
    }
    if (property.enum && !property.enum.includes(value as string | number | boolean)) {
      throw new Error(`Tool argument "${key}" is not an allowed value.`);
    }
  }
  return { ...args };
}

/**
 * Model tool calls are proposals, not commands. Hosts must pass an explicit
 * approval value before a registered handler can run.
 */
export class SafeToolRegistry {
  private readonly tools = new Map<string, RegisteredTool>();

  register(definition: SafeToolDefinition, handler: ToolHandler): void {
    validateDefinition(definition);
    if (this.tools.has(definition.name)) {
      throw new Error(`Tool "${definition.name}" is already registered.`);
    }
    this.tools.set(definition.name, { definition: { ...definition }, handler });
  }

  unregister(name: string): boolean {
    return this.tools.delete(name);
  }

  definitions(): SafeToolDefinition[] {
    return [...this.tools.values()].map(({ definition }) => ({
      ...definition,
      parameters: {
        ...definition.parameters,
        properties: { ...definition.parameters.properties },
        required: [...(definition.parameters.required ?? [])],
      },
    }));
  }

  validate(call: ParsedToolCall): { name: string; arguments: Record<string, unknown>; requiresApproval: boolean } {
    const registered = this.tools.get(call.name);
    if (!registered) throw new Error(`Tool "${call.name}" is not allow-listed.`);
    return {
      name: call.name,
      arguments: validateArguments(registered.definition.parameters, call.arguments),
      requiresApproval: registered.definition.requiresApproval !== false,
    };
  }

  async execute(call: ParsedToolCall, userApproved = false): Promise<unknown> {
    const validated = this.validate(call);
    if (validated.requiresApproval && userApproved !== true) {
      throw new Error(`Tool "${call.name}" requires explicit user approval.`);
    }
    const registered = this.tools.get(validated.name)!;
    return registered.handler(validated.arguments);
  }
}
