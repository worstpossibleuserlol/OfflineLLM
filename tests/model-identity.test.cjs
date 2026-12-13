const test = require('node:test');
const assert = require('node:assert/strict');

const {
  formatParameterCount,
  summarizeModelIdentity,
} = require('../node_modules/.cache/offlinellm-test/engine/ModelIdentity.js');

test('GGUF general.name is shown instead of an opaque filename', () => {
  const identity = summarizeModelIdentity({
    modelUri: 'file:///models/model-Q4_K_M.gguf',
    modelDescription: 'llama.cpp loaded model',
    metadata: {
      'general.name': 'Qwen3 0.6B Instruct',
      'general.architecture': 'qwen3',
      'qwen3.context_length': 32768,
    },
  });
  assert.equal(identity.modelName, 'Qwen3 0.6B Instruct');
  assert.equal(identity.architecture, 'qwen3');
  assert.equal(identity.contextLength, 32768);
  assert.equal(identity.quantization, 'Q4_K_M');
  assert.equal(identity.fileName, 'model-Q4_K_M.gguf');
});

test('filename provides a quantization fallback when metadata omits it', () => {
  const identity = summarizeModelIdentity({
    modelUri: '/models/small-model-IQ4_NL.gguf',
    metadata: { 'general.name': 'Small Model' },
  });
  assert.equal(identity.quantization, 'IQ4_NL');
});

test('model description is the fallback display name before the filename', () => {
  const identity = summarizeModelIdentity({
    modelUri: '/models/renamed-file.gguf',
    modelDescription: 'Mistral 7B',
    metadata: {},
  });
  assert.equal(identity.modelName, 'Mistral 7B');
  assert.equal(identity.architecture, null);
  assert.equal(identity.contextLength, null);
});

test('only scalar metadata is copied into the model summary', () => {
  const identity = summarizeModelIdentity({
    modelUri: '/models/local.gguf',
    metadata: {
      'general.name': 'Local Model',
      'general.alignment': 32,
      'tokenizer.ggml.tokens': ['one', 'two'],
      nested: { ignored: true },
    },
  });
  assert.deepEqual(identity.metadata, {
    'general.name': 'Local Model',
    'general.alignment': 32,
  });
});

test('parameter counts get compact display labels', () => {
  assert.equal(formatParameterCount(1_500_000_000), '1.5B parameters');
  assert.equal(formatParameterCount(7_000_000), '7M parameters');
  assert.equal(formatParameterCount(950), '950 parameters');
  assert.equal(formatParameterCount(0), 'Unknown size');
});
