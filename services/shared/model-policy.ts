/**
 * Model policy for re:Invent Companion Next.
 *
 * This module is the ONLY place model IDs, per-task defaults, timeouts, token
 * caps, daily request caps, and cost estimates may be defined. Views and
 * services must call `selectModel` / `enforceDaily` instead of hard-coding a
 * model ID or calling Bedrock directly.
 *
 * Security: `assertAllowed` is an allowlist. A client may pick a model only by
 * sending one of the registry IDs; arbitrary client-provided IDs are rejected.
 * Ergo is opt-in only and is disabled in the default feature-flag map.
 *
 * Not yet wired to any AWS call (T-012). Prices are estimates and must be
 * re-checked against the AWS pricing page before any real Bedrock call.
 */

export const MODEL_IDS = {
  nova: 'us.amazon.nova-2-lite-v1:0',
  ergo: 'us.amazon.ergo-1.0',
  haiku: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
} as const;

export type ModelId = (typeof MODEL_IDS)[keyof typeof MODEL_IDS];
export type ModelKey = keyof typeof MODEL_IDS;

export type Task = 'rewrite' | 'answer' | 'summary' | 'recommendation' | 'ergo';

export const DEFAULT_MODEL_ID: ModelId = MODEL_IDS.nova;

/**
 * Per-task default models.
 * rewrite/summary/recommendation are cheap Nova work; answer defaults to the
 * optional-quality Haiku model; Ergo mode defaults to Ergo but only runs when
 * the Ergo feature flag is explicitly enabled.
 */
export const TASK_DEFAULT_MODEL: Record<Task, ModelId> = {
  rewrite: MODEL_IDS.nova,
  answer: MODEL_IDS.haiku,
  summary: MODEL_IDS.nova,
  recommendation: MODEL_IDS.nova,
  ergo: MODEL_IDS.ergo,
};

export const ERGO_TIMEOUT_MS = 40_000;
export const ERGO_DAILY_REQUEST_CAP = 150;
export const ERGO_RECOMMENDATION_MAX_OUTPUT_TOKENS = 16_000;
export const ERGO_CHAT_MAX_OUTPUT_TOKENS = 4_000;

/**
 * Feature flags are opt-in gates. Ergo is off by default; Nova and Haiku are
 * on so the normal task defaults work without extra configuration.
 */
export type FeatureFlagMap = Partial<Record<ModelKey, boolean>>;

export const DEFAULT_FEATURE_FLAGS: FeatureFlagMap = {
  nova: true,
  haiku: true,
  ergo: false,
};

export interface ModelRegistryEntry {
  id: ModelId;
  key: ModelKey;
  label: string;
  /** Feature-flag key that must be true before this model may be selected. */
  featureFlag: ModelKey;
  /** True when the model may never run without an explicit opt-in. */
  optInOnly: boolean;
  timeoutMs: number;
  maxOutputTokens: number;
  dailyRequestCap: number;
  /** Estimate only; not a verified AWS price. See services/shared/README.md. */
  estimatedUsdPerCall: number;
}

export const MODEL_REGISTRY: Record<ModelId, ModelRegistryEntry> = {
  [MODEL_IDS.nova]: {
    id: MODEL_IDS.nova,
    key: 'nova',
    label: 'Amazon Nova 2 Lite',
    featureFlag: 'nova',
    optInOnly: false,
    timeoutMs: 15_000,
    maxOutputTokens: 1_200,
    dailyRequestCap: 500,
    estimatedUsdPerCall: 0.001,
  },
  [MODEL_IDS.haiku]: {
    id: MODEL_IDS.haiku,
    key: 'haiku',
    label: 'Claude Haiku 4.5 (optional quality)',
    featureFlag: 'haiku',
    optInOnly: false,
    timeoutMs: 20_000,
    maxOutputTokens: 1_600,
    dailyRequestCap: 300,
    estimatedUsdPerCall: 0.002,
  },
  [MODEL_IDS.ergo]: {
    id: MODEL_IDS.ergo,
    key: 'ergo',
    label: 'Amazon Ergo (opt-in)',
    featureFlag: 'ergo',
    optInOnly: true,
    timeoutMs: ERGO_TIMEOUT_MS,
    maxOutputTokens: ERGO_CHAT_MAX_OUTPUT_TOKENS,
    dailyRequestCap: ERGO_DAILY_REQUEST_CAP,
    estimatedUsdPerCall: 0.02,
  },
};

export interface SelectModelOptions {
  /** Feature flags for this deployment/user. Defaults are merged underneath. */
  featureFlags?: FeatureFlagMap;
  /**
   * A model ID chosen by a client picker. Any value not in MODEL_REGISTRY is
   * rejected by `assertAllowed`; known-but-disabled models fall back safely.
   */
  requestedModelId?: string;
}

export interface ModelSelection {
  task: Task;
  modelId: ModelId;
  model: ModelRegistryEntry;
  timeoutMs: number;
  maxOutputTokens: number;
  dailyRequestCap: number;
  estimatedUsdPerCall: number;
  /** The raw client value, if one was supplied (useful for audit logs). */
  requestedModelId?: string;
  /** Set when the requested/default model could not be used. */
  fallbackReason?: 'ergo-opt-in-required' | 'model-disabled';
}

export interface DailyEnforcement {
  allowed: boolean;
  task: Task;
  modelId: ModelId;
  dailyRequestCap: number;
  usedToday: number;
  remaining: number;
  reason?: 'daily-cap-exceeded';
  /** Model to use for a non-AI/cheap fallback answer when the cap is hit. */
  fallbackModelId?: ModelId;
}

/**
 * Allowlist check. Throws for unknown or malformed client-provided model IDs.
 * This is the security boundary for the model picker / ERGO mode pattern.
 */
export function assertAllowed(modelId: string): asserts modelId is ModelId {
  if (
    typeof modelId !== 'string' ||
    !Object.prototype.hasOwnProperty.call(MODEL_REGISTRY, modelId)
  ) {
    throw new Error(`Disallowed model id: ${String(modelId)}`);
  }
}

/** True when the model's feature flag is enabled in the supplied map. */
export function isModelEnabled(
  modelId: ModelId,
  featureFlags: FeatureFlagMap = DEFAULT_FEATURE_FLAGS,
): boolean {
  const entry = MODEL_REGISTRY[modelId];
  return featureFlags[entry.featureFlag] === true;
}

/**
 * Ergo recommendations may produce up to 16k tokens; Ergo chat and all other
 * Ergo tasks are capped at 4k. Other models keep their small registry default.
 */
export function effectiveMaxOutputTokens(modelId: ModelId, task: Task): number {
  if (modelId === MODEL_IDS.ergo) {
    return task === 'recommendation'
      ? ERGO_RECOMMENDATION_MAX_OUTPUT_TOKENS
      : ERGO_CHAT_MAX_OUTPUT_TOKENS;
  }
  return MODEL_REGISTRY[modelId].maxOutputTokens;
}

function assertTask(task: string): asserts task is Task {
  if (!Object.prototype.hasOwnProperty.call(TASK_DEFAULT_MODEL, task)) {
    throw new Error(`Unknown task: ${String(task)}`);
  }
}

/**
 * Resolve the model and effective limits for a task.
 *
 * - Uses the per-task default unless a client requested a model.
 * - Rejects arbitrary client model IDs through `assertAllowed`.
 * - Falls back to the default Nova model when a known model is disabled,
 *   including Ergo when its opt-in flag is off.
 */
export function selectModel(task: Task, opts: SelectModelOptions = {}): ModelSelection {
  assertTask(task);

  const featureFlags: FeatureFlagMap = {
    ...DEFAULT_FEATURE_FLAGS,
    ...opts.featureFlags,
  };

  let modelId: ModelId;
  if (opts.requestedModelId !== undefined) {
    assertAllowed(opts.requestedModelId);
    modelId = opts.requestedModelId;
  } else {
    modelId = TASK_DEFAULT_MODEL[task];
  }

  let fallbackReason: ModelSelection['fallbackReason'];
  if (!isModelEnabled(modelId, featureFlags)) {
    fallbackReason = modelId === MODEL_IDS.ergo ? 'ergo-opt-in-required' : 'model-disabled';
    modelId = DEFAULT_MODEL_ID;
    if (!isModelEnabled(modelId, featureFlags)) {
      throw new Error('The default model is disabled; enable its feature flag before use.');
    }
  }

  const model = MODEL_REGISTRY[modelId];

  return {
    task,
    modelId,
    model,
    timeoutMs: model.timeoutMs,
    maxOutputTokens: effectiveMaxOutputTokens(modelId, task),
    dailyRequestCap: model.dailyRequestCap,
    estimatedUsdPerCall: model.estimatedUsdPerCall,
    requestedModelId: opts.requestedModelId,
    fallbackReason,
  };
}

/**
 * Enforce the per-user daily request cap for a task's default model.
 * Returns `allowed: false` with a reason and fallback model when the cap is
 * reached. Ergo uses its own separate cap (150/day).
 */
export function enforceDaily(task: Task, usedToday: number): DailyEnforcement {
  assertTask(task);

  if (!Number.isInteger(usedToday) || usedToday < 0) {
    throw new RangeError(`usedToday must be a non-negative integer: ${usedToday}`);
  }

  const modelId = TASK_DEFAULT_MODEL[task];
  const dailyRequestCap = MODEL_REGISTRY[modelId].dailyRequestCap;

  if (usedToday >= dailyRequestCap) {
    return {
      allowed: false,
      task,
      modelId,
      dailyRequestCap,
      usedToday,
      remaining: 0,
      reason: 'daily-cap-exceeded',
      fallbackModelId: modelId === DEFAULT_MODEL_ID ? undefined : DEFAULT_MODEL_ID,
    };
  }

  return {
    allowed: true,
    task,
    modelId,
    dailyRequestCap,
    usedToday,
    remaining: dailyRequestCap - usedToday,
  };
}

/**
 * Estimate the daily USD cost for a task's default model.
 * Estimates only; callers must not treat this as a billing guarantee.
 */
export function estimateDailyCost(task: Task, requests: number): number {
  assertTask(task);

  if (!Number.isFinite(requests) || requests < 0) {
    throw new RangeError(`requests must be a non-negative number: ${requests}`);
  }

  const modelId = TASK_DEFAULT_MODEL[task];
  const cost = requests * MODEL_REGISTRY[modelId].estimatedUsdPerCall;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
