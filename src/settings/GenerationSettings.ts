import type { GenerateOptions } from '../engine/types';

export type GenerationSettings = {
  maxOutputTokens: number;
  temperature: number;
  topP: number;
  topK: number;
  repeatPenalty: number;
  stopSequences: string[];
  enableThinking: boolean;
};

export const DEFAULT_GENERATION_SETTINGS: GenerationSettings = {
  maxOutputTokens: 512,
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  repeatPenalty: 1.05,
  stopSequences: [],
  enableThinking: false,
};

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Normalize persisted/imported preferences before they reach the native engine. */
export function normalizeGenerationSettings(value: unknown): GenerationSettings {
  const input = typeof value === 'object' && value !== null
    ? value as Partial<GenerationSettings>
    : {};
  const stopSequences = Array.isArray(input.stopSequences)
    ? [...new Set(input.stopSequences
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0 && item.length <= 128))]
      .slice(0, 8)
    : [];

  return {
    maxOutputTokens: Math.floor(clamp(
      finiteNumber(input.maxOutputTokens, DEFAULT_GENERATION_SETTINGS.maxOutputTokens), 16, 4096,
    )),
    temperature: clamp(
      finiteNumber(input.temperature, DEFAULT_GENERATION_SETTINGS.temperature), 0, 2,
    ),
    topP: clamp(
      finiteNumber(input.topP, DEFAULT_GENERATION_SETTINGS.topP), 0.01, 1,
    ),
    topK: Math.floor(clamp(
      finiteNumber(input.topK, DEFAULT_GENERATION_SETTINGS.topK), 0, 200,
    )),
    repeatPenalty: clamp(
      finiteNumber(input.repeatPenalty, DEFAULT_GENERATION_SETTINGS.repeatPenalty), 0.8, 2,
    ),
    stopSequences,
    enableThinking: input.enableThinking === true,
  };
}

export function toGenerateOptions(settings: GenerationSettings): GenerateOptions {
  return {
    maxTokens: settings.maxOutputTokens,
    temperature: settings.temperature,
    topP: settings.topP,
    topK: settings.topK,
    repeatPenalty: settings.repeatPenalty,
    ...(settings.stopSequences.length > 0 ? { stop: settings.stopSequences } : {}),
    enableThinking: settings.enableThinking,
  };
}
