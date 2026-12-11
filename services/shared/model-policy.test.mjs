import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_FEATURE_FLAGS,
  ERGO_CHAT_MAX_OUTPUT_TOKENS,
  ERGO_DAILY_REQUEST_CAP,
  ERGO_RECOMMENDATION_MAX_OUTPUT_TOKENS,
  ERGO_TIMEOUT_MS,
  MODEL_IDS,
  MODEL_REGISTRY,
  TASK_DEFAULT_MODEL,
  assertAllowed,
  effectiveMaxOutputTokens,
  enforceDaily,
  estimateDailyCost,
  isModelEnabled,
  selectModel,
} from './model-policy.ts';

test('per-task defaults are Nova / Haiku as specified', () => {
  assert.equal(TASK_DEFAULT_MODEL.rewrite, MODEL_IDS.nova);
  assert.equal(TASK_DEFAULT_MODEL.answer, MODEL_IDS.haiku);
  assert.equal(TASK_DEFAULT_MODEL.summary, MODEL_IDS.nova);
  assert.equal(TASK_DEFAULT_MODEL.recommendation, MODEL_IDS.nova);
  assert.equal(TASK_DEFAULT_MODEL.ergo, MODEL_IDS.ergo);

  assert.equal(selectModel('rewrite').modelId, MODEL_IDS.nova);
  assert.equal(selectModel('answer').modelId, MODEL_IDS.haiku);
  assert.equal(selectModel('summary').modelId, MODEL_IDS.nova);
  assert.equal(selectModel('recommendation').modelId, MODEL_IDS.nova);
});

test('Ergo is opt-in only and falls back to Nova when the flag is off', () => {
  assert.equal(DEFAULT_FEATURE_FLAGS.ergo, false);

  const fallback = selectModel('ergo');
  assert.equal(fallback.modelId, MODEL_IDS.nova);
  assert.equal(fallback.fallbackReason, 'ergo-opt-in-required');

  const explicit = selectModel('recommendation', {
    requestedModelId: MODEL_IDS.ergo,
    featureFlags: { ergo: false },
  });
  assert.equal(explicit.modelId, MODEL_IDS.nova);
  assert.equal(explicit.fallbackReason, 'ergo-opt-in-required');

  const optedIn = selectModel('ergo', { featureFlags: { ergo: true } });
  assert.equal(optedIn.modelId, MODEL_IDS.ergo);
  assert.equal(optedIn.fallbackReason, undefined);
});

test('unknown or arbitrary client model ids are rejected', () => {
  assert.throws(() => assertAllowed('gpt-4o'), /Disallowed model id/);
  assert.throws(() => assertAllowed('us.amazon.nova-2-lite-v1:0 '), /Disallowed model id/);
  assert.throws(() => assertAllowed(''), /Disallowed model id/);
  assert.throws(
    () => selectModel('rewrite', { requestedModelId: 'some-client-injected-model' }),
    /Disallowed model id/,
  );

  // Known IDs are accepted.
  assert.doesNotThrow(() => assertAllowed(MODEL_IDS.nova));
  assert.doesNotThrow(() => assertAllowed(MODEL_IDS.haiku));
  assert.equal(
    selectModel('rewrite', { requestedModelId: MODEL_IDS.haiku }).modelId,
    MODEL_IDS.haiku,
  );
});

test('a known but disabled model falls back to the default', () => {
  const selection = selectModel('answer', { featureFlags: { haiku: false } });
  assert.equal(selection.modelId, MODEL_IDS.nova);
  assert.equal(selection.fallbackReason, 'model-disabled');
});

test('daily cap enforcement returns allowed or a fallback reason', () => {
  const underCap = enforceDaily('recommendation', 499);
  assert.equal(underCap.allowed, true);
  assert.equal(underCap.remaining, 1);

  const atCap = enforceDaily('recommendation', 500);
  assert.equal(atCap.allowed, false);
  assert.equal(atCap.reason, 'daily-cap-exceeded');
  assert.equal(atCap.remaining, 0);
  // Recommendation already uses the default Nova model, so there is no cheaper
  // fallback model to return.
  assert.equal(atCap.fallbackModelId, undefined);

  const overCap = enforceDaily('recommendation', 501);
  assert.equal(overCap.allowed, false);

  // A non-default task falls back to Nova when its cap is reached.
  const answerAtCap = enforceDaily('answer', 300);
  assert.equal(answerAtCap.allowed, false);
  assert.equal(answerAtCap.reason, 'daily-cap-exceeded');
  assert.equal(answerAtCap.fallbackModelId, MODEL_IDS.nova);

  assert.throws(() => enforceDaily('rewrite', -1), RangeError);
});

test('Ergo has a separate 150 request/day cap', () => {
  assert.equal(ERGO_DAILY_REQUEST_CAP, 150);
  assert.equal(MODEL_REGISTRY[MODEL_IDS.ergo].dailyRequestCap, 150);

  const underCap = enforceDaily('ergo', 149);
  assert.equal(underCap.allowed, true);
  assert.equal(underCap.remaining, 1);

  const atCap = enforceDaily('ergo', 150);
  assert.equal(atCap.allowed, false);
  assert.equal(atCap.reason, 'daily-cap-exceeded');
  assert.equal(atCap.fallbackModelId, MODEL_IDS.nova);
});

test('cost estimates use per-task model prices', () => {
  assert.equal(estimateDailyCost('rewrite', 1000), 1);
  assert.equal(estimateDailyCost('answer', 1000), 2);
  assert.equal(estimateDailyCost('summary', 3), 0.003);
  assert.equal(estimateDailyCost('recommendation', 1000), 1);
  assert.equal(estimateDailyCost('ergo', 150), 3);
  assert.equal(estimateDailyCost('rewrite', 0), 0);

  assert.throws(() => estimateDailyCost('rewrite', -5), RangeError);
});

test('timeout and output token limits are effective per task', () => {
  const nova = selectModel('summary');
  assert.equal(nova.timeoutMs, 15_000);
  assert.equal(nova.maxOutputTokens, 1_200);

  const haiku = selectModel('answer');
  assert.equal(haiku.timeoutMs, 20_000);
  assert.equal(haiku.maxOutputTokens, 1_600);

  const ergoChat = selectModel('ergo', { featureFlags: { ergo: true } });
  assert.equal(ergoChat.timeoutMs, ERGO_TIMEOUT_MS);
  assert.equal(ergoChat.timeoutMs, 40_000);
  assert.equal(ergoChat.maxOutputTokens, ERGO_CHAT_MAX_OUTPUT_TOKENS);
  assert.equal(ergoChat.maxOutputTokens, 4_000);

  const ergoRecommendation = selectModel('recommendation', {
    requestedModelId: MODEL_IDS.ergo,
    featureFlags: { ergo: true },
  });
  assert.equal(ergoRecommendation.timeoutMs, 40_000);
  assert.equal(ergoRecommendation.maxOutputTokens, ERGO_RECOMMENDATION_MAX_OUTPUT_TOKENS);
  assert.equal(ergoRecommendation.maxOutputTokens, 16_000);

  assert.equal(effectiveMaxOutputTokens(MODEL_IDS.ergo, 'recommendation'), 16_000);
  assert.equal(effectiveMaxOutputTokens(MODEL_IDS.ergo, 'answer'), 4_000);
});

test('registry entries carry feature flags, caps, timeout, tokens, and price', () => {
  for (const id of Object.values(MODEL_IDS)) {
    const entry = MODEL_REGISTRY[id];
    assert.equal(entry.id, id);
    assert.equal(typeof entry.timeoutMs, 'number');
    assert.equal(typeof entry.maxOutputTokens, 'number');
    assert.equal(typeof entry.dailyRequestCap, 'number');
    assert.equal(typeof entry.estimatedUsdPerCall, 'number');
    assert.equal(isModelEnabled(id, DEFAULT_FEATURE_FLAGS), entry.featureFlag !== 'ergo');
  }
});
