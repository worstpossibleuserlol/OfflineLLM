const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildDeviceTuningPlan,
  DEFAULT_DEVICE_PERFORMANCE_SETTINGS,
} = require('../node_modules/.cache/offlinellm-test/device/DeviceTuning.js');
const { assessRuntimeSafety } = require('../node_modules/.cache/offlinellm-test/device/RuntimeSafety.js');
const { normalizeGenerationSettings } = require('../node_modules/.cache/offlinellm-test/settings/GenerationSettings.js');
const { assessModelFit } = require('../node_modules/.cache/offlinellm-test/memory/ModelFitAdvisor.js');

const baseSettings = {
  ...DEFAULT_DEVICE_PERFORMANCE_SETTINGS,
  enableGpuOffload: true,
  gpuLayers: 24,
};

const baseFacts = {
  manufacturer: 'Test',
  model: 'Test phone',
  cpuCores: 8,
  totalMemoryMB: 8192,
  availableMemoryMB: 5200,
  androidApiLevel: 35,
  thermalStatus: 0,
};

test('Adreno 740 uses OpenCL only when the native runtime reports it', () => {
  const plan = buildDeviceTuningPlan({
    ...baseFacts,
    gpuName: 'Qualcomm Adreno 740',
    backendDevices: [{ backend: 'OpenCL', deviceName: 'Adreno 740', type: 'GPU' }],
  }, baseSettings);
  assert.equal(plan.profileId, 'adreno-opencl');
  assert.equal(plan.selectedBackend, 'opencl');
  assert.equal(plan.gpuOffloadEnabled, true);
  assert.equal(plan.engine.gpuLayers, 16);
});

test('Mali uses Vulkan only when the native runtime reports a matching Vulkan device', () => {
  const plan = buildDeviceTuningPlan({
    ...baseFacts,
    gpuName: 'ARM Mali-G610 MC2',
    backendDevices: [{ backend: 'Vulkan', deviceName: 'Mali-G610', type: 'GPU' }],
  }, baseSettings);
  assert.equal(plan.profileId, 'mali-vulkan');
  assert.equal(plan.selectedBackend, 'vulkan');
  assert.equal(plan.gpuOffloadEnabled, true);
  assert.equal(plan.engine.gpuLayers, 8);
});

test('Mali without a Vulkan build stays on the tuned CPU profile', () => {
  const plan = buildDeviceTuningPlan({
    ...baseFacts,
    gpuName: 'Mali-G610 MC2',
    backendDevices: [{ backend: 'CPU', deviceName: 'CPU', type: 'CPU' }],
  }, baseSettings);
  assert.equal(plan.profileId, 'mali-cpu');
  assert.equal(plan.selectedBackend, 'cpu');
  assert.equal(plan.engine.gpuLayers, 0);
});

test('unknown thermal state blocks GPU offload by default', () => {
  const plan = buildDeviceTuningPlan({
    ...baseFacts,
    thermalStatus: undefined,
    gpuName: 'Adreno 740',
    backendDevices: [{ backend: 'OpenCL', deviceName: 'Adreno 740', type: 'GPU' }],
  }, baseSettings);
  assert.equal(plan.gpuOffloadEnabled, false);
  assert.equal(plan.selectedBackend, 'cpu');
});

test('low-memory callback blocks model loading', () => {
  const plan = buildDeviceTuningPlan({
    ...baseFacts,
    lowMemoryWarning: true,
    gpuName: 'Mali-G610',
  }, baseSettings);
  assert.equal(plan.canLoadModel, false);
  assert.match(plan.loadBlockReason, /low-memory/i);
});

test('power saver automatically activates battery limits', () => {
  const plan = buildDeviceTuningPlan({
    ...baseFacts,
    powerSaveMode: true,
    gpuName: 'Mali-G610',
  }, { ...baseSettings, mode: 'performance' });
  assert.equal(plan.effectiveMode, 'battery');
  assert.ok(plan.engine.contextSize <= 2048);
  assert.ok(plan.engine.batchSize <= 64);
  assert.equal(plan.engine.parallelSequences, 1);
});

test('critical thermal state blocks model loading', () => {
  const plan = buildDeviceTuningPlan({
    ...baseFacts,
    thermalStatus: 4,
    gpuName: 'Adreno 740',
  }, baseSettings);
  assert.equal(plan.canLoadModel, false);
  assert.equal(plan.gpuOffloadEnabled, false);
});

test('runtime safety blocks severe thermal and critical memory pressure', () => {
  const hot = assessRuntimeSafety({ thermalStatus: 4 }, 512);
  const lowMemory = assessRuntimeSafety({ availableMemoryMB: 300, lowMemoryWarning: true }, 512);
  assert.equal(hot.canStartGeneration, false);
  assert.equal(lowMemory.canStartGeneration, false);
  assert.equal(lowMemory.level, 'critical');
});

test('generation settings are bounded and stop sequences are sanitized', () => {
  const settings = normalizeGenerationSettings({
    temperature: 9,
    topP: -1,
    topK: 999,
    repeatPenalty: 0.1,
    maxOutputTokens: 99999,
    stopSequences: ['END', '', 'END', 'x'.repeat(129), 4],
    enableThinking: true,
  });
  assert.equal(settings.temperature, 2);
  assert.equal(settings.topP, 0.01);
  assert.equal(settings.topK, 200);
  assert.equal(settings.repeatPenalty, 0.8);
  assert.equal(settings.maxOutputTokens, 4096);
  assert.deepEqual(settings.stopSequences, ['END']);
  assert.equal(settings.enableThinking, true);
});

test('model fit advisor warns when rough memory estimate exceeds available budget', () => {
  const fit = assessModelFit({
    modelFileBytes: 3 * 1024 * 1024 * 1024,
    availableMemoryMB: 2048,
    safetyReserveMB: 768,
  });
  assert.equal(fit.status, 'not-recommended');
  assert.equal(fit.isApproximation, true);
});

test('model fit advisor reports unknown rather than guessing without memory data', () => {
  const fit = assessModelFit({ modelFileBytes: 1024 * 1024 * 1024 });
  assert.equal(fit.status, 'unknown');
  assert.equal(fit.availableMemoryBytes, null);
});

test('model loading is blocked when free RAM does not clear the Android reserve', () => {
  const plan = buildDeviceTuningPlan({
    ...baseFacts,
    availableMemoryMB: 1000,
    gpuName: 'Mali-G610',
  }, { ...DEFAULT_DEVICE_PERFORMANCE_SETTINGS });
  assert.ok(plan.usableMemoryMB < 512);
  assert.equal(plan.canLoadModel, false);
  assert.match(plan.loadBlockReason, /memory reserve/i);
});
