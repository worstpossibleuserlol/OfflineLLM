import type { ThermalStatus } from './DeviceTuning';

export type RuntimeSafetySnapshot = {
  availableMemoryMB?: number;
  thermalStatus?: ThermalStatus;
  /** Host app may forward Android onLowMemory/onTrimMemory signals. */
  lowMemoryWarning?: boolean;
};

export type RuntimeSafetyAssessment = {
  level: 'normal' | 'caution' | 'high' | 'critical';
  canStartGeneration: boolean;
  shouldReduceWorkload: boolean;
  suggestedMaxOutputTokens: number;
  reasons: string[];
};

/** Convert host-provided Android thermal/memory signals into safe workload limits. */
export function assessRuntimeSafety(
  snapshot: RuntimeSafetySnapshot,
  requestedMaxTokens = 512,
): RuntimeSafetyAssessment {
  if (!Number.isInteger(requestedMaxTokens) || requestedMaxTokens < 1) {
    throw new Error('requestedMaxTokens must be a positive integer.');
  }

  const reasons: string[] = [];
  const thermal = snapshot.thermalStatus;
  const memory = snapshot.availableMemoryMB;
  const criticalThermal = thermal !== undefined && thermal >= 4;
  const highThermal = thermal !== undefined && thermal >= 3;
  const elevatedThermal = thermal !== undefined && thermal >= 2;
  const criticalMemory =
    snapshot.lowMemoryWarning === true ||
    (memory !== undefined && memory < 512);
  const lowMemory = memory !== undefined && memory < 1024;

  if (criticalThermal) reasons.push('Android reports critical thermal pressure; pause inference and cool the device.');
  else if (highThermal) reasons.push('Android reports severe thermal pressure; avoid starting another generation.');
  else if (elevatedThermal) reasons.push('Android reports elevated thermal pressure; reduce the workload.');
  if (criticalMemory) reasons.push('Android reports very low memory; unload unused models or pause inference.');
  else if (lowMemory) reasons.push('Available memory is low; use a short response and avoid loading another model.');

  const level =
    criticalThermal || criticalMemory ? 'critical' :
    highThermal || lowMemory ? 'high' :
    elevatedThermal ? 'caution' : 'normal';

  const suggestedMaxOutputTokens =
    criticalMemory || criticalThermal ? Math.min(requestedMaxTokens, 64) :
    highThermal ? Math.min(requestedMaxTokens, 96) :
    elevatedThermal || lowMemory ? Math.min(requestedMaxTokens, 192) :
    requestedMaxTokens;

  return {
    level,
    canStartGeneration: !criticalThermal && !highThermal && !criticalMemory,
    shouldReduceWorkload: level !== 'normal',
    suggestedMaxOutputTokens,
    reasons,
  };
}
