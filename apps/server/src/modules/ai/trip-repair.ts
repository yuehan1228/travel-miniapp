import {
  TripPlanSchema,
  type TripPlan
} from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
import type { LLMProvider, LLMUsage } from '../../providers/llm/index.js';
import { buildTripGenerationContext } from './context-builder.js';
import { hydrateTripPlanFacts } from './fact-hydrator.js';
import {
  validateAiTripOutput,
  type OutputValidationError,
  type OutputValidationOptions
} from './output-validator.js';
import { buildTripGenerationPrompt } from './prompts/generate-trip.js';
import { buildTripRepairPrompt } from './prompts/repair.prompt.js';
import type { TripGenerationOptions } from './trip-generator.js';

export interface TripGenerationAndRepairResult {
  plan: TripPlan;
  rawPlan: TripPlan;
  repaired: boolean;
  attempts: number;
  unknownPoiIds: string[];
  usage: LLMUsage;
  latencyMs: number;
  model: string;
  promptVersion: string;
  repairErrors?: OutputValidationError[];
}

function combineUsage(u1: LLMUsage, u2?: LLMUsage): LLMUsage {
  if (!u2) return { ...u1 };
  return {
    inputTokens: (u1.inputTokens || 0) + (u2.inputTokens || 0),
    outputTokens: (u1.outputTokens || 0) + (u2.outputTokens || 0),
    totalTokens: (u1.totalTokens || 0) + (u2.totalTokens || 0)
  };
}

/**
 * 调度 LLM 结构化生成 TripPlan，执行 Schema & 业务规则校验，并在校验失败时执行最多一次定向修复
 */
export async function generateAndValidateTripPlan(
  llmProvider: LLMProvider,
  options: TripGenerationOptions
): Promise<TripGenerationAndRepairResult> {
  const startTime = Date.now();
  let totalUsage: LLMUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  let attempts = 0;

  // 1. 构建精简白名单 Context
  const context = buildTripGenerationContext(options);

  const validationOptions: OutputValidationOptions = {
    destination: options.destination,
    startDate: options.startDate,
    endDate: options.endDate,
    peopleCount: options.peopleCount,
    pace: options.mergedConstraints.pace,
    allowedPois: options.candidatePois,
    allowedPoiIds: context.allowedPoiIds,
    weatherEvaluations: options.weatherEvaluations,
    isElderlyOrChild: options.mergedConstraints.isElderlyOrChild
  };

  // Step 1: 初次生成 (Attempt 1)
  attempts++;
  const { systemPrompt: genSystemPrompt, userPrompt: genUserPrompt, promptVersion: genPromptVersion } =
    buildTripGenerationPrompt(context);

  const response1 = await llmProvider.generateStructured<TripPlan>({
    operation: 'generate_trip',
    systemPrompt: genSystemPrompt,
    userPrompt: genUserPrompt,
    schema: TripPlanSchema,
    schemaName: 'trip_plan',
    temperature: options.temperature ?? 0.2,
    model: options.model
  });

  totalUsage = combineUsage(totalUsage, response1.usage);
  const rawPlan1 = response1.data;

  // 校验初次生成结果
  const valResult1 = validateAiTripOutput(rawPlan1, validationOptions);

  if (valResult1.isValid) {
    const hydration = hydrateTripPlanFacts({
      rawPlan: rawPlan1,
      destination: options.destination,
      startDate: options.startDate,
      endDate: options.endDate,
      peopleCount: options.peopleCount,
      weatherList: options.weatherList,
      candidatePois: options.candidatePois,
      accommodationSuggestions: options.accommodationSuggestions,
      routeLegs: options.routeLegs,
      transportMode: options.mergedConstraints.transportPreference
    });

    const postHydrationValidation = validateAiTripOutput(hydration.plan, validationOptions);
    if (!postHydrationValidation.isValid) {
      const errorDetails = postHydrationValidation.errors.map((e) => `[${e.code}] ${e.path}: ${e.message}`).join('; ');
      throw new AppError(
        'AI_INVALID_OUTPUT',
        502,
        `Hydrated trip plan failed post-hydration validation: ${errorDetails}`
      );
    }

    return {
      plan: hydration.plan,
      rawPlan: rawPlan1,
      repaired: false,
      attempts,
      unknownPoiIds: hydration.unknownPoiIds,
      usage: totalUsage,
      latencyMs: Math.max(1, Date.now() - startTime),
      model: response1.model,
      promptVersion: genPromptVersion
    };
  }

  // Step 2: 定向修复 (Attempt 2 - 最多修复一次)
  attempts++;
  const { systemPrompt: repairSystemPrompt, userPrompt: repairUserPrompt, promptVersion: repairPromptVersion } =
    buildTripRepairPrompt(context, rawPlan1, valResult1.errors);

  const response2 = await llmProvider.generateStructured<TripPlan>({
    operation: 'repair_trip',
    systemPrompt: repairSystemPrompt,
    userPrompt: repairUserPrompt,
    schema: TripPlanSchema,
    schemaName: 'trip_plan',
    temperature: 0.1,
    model: options.model
  });

  totalUsage = combineUsage(totalUsage, response2.usage);
  const rawPlan2 = response2.data;

  // 校验修复后结果
  const valResult2 = validateAiTripOutput(rawPlan2, validationOptions);

  if (!valResult2.isValid) {
    const errorDetails = valResult2.errors.map((e) => `[${e.code}] ${e.path}: ${e.message}`).join('; ');
    throw new AppError(
      'AI_INVALID_OUTPUT',
      502,
      `Trip generation failed validation after repair attempt: ${errorDetails}`
    );
  }

  const hydration = hydrateTripPlanFacts({
    rawPlan: rawPlan2,
    destination: options.destination,
    startDate: options.startDate,
    endDate: options.endDate,
    peopleCount: options.peopleCount,
    weatherList: options.weatherList,
    candidatePois: options.candidatePois,
    accommodationSuggestions: options.accommodationSuggestions,
    routeLegs: options.routeLegs,
    transportMode: options.mergedConstraints.transportPreference
  });

  const postHydrationValidation2 = validateAiTripOutput(hydration.plan, validationOptions);
  if (!postHydrationValidation2.isValid) {
    const errorDetails = postHydrationValidation2.errors.map((e) => `[${e.code}] ${e.path}: ${e.message}`).join('; ');
    throw new AppError(
      'AI_INVALID_OUTPUT',
      502,
      `Hydrated trip plan failed post-hydration validation: ${errorDetails}`
    );
  }

  return {
    plan: hydration.plan,
    rawPlan: rawPlan2,
    repaired: true,
    attempts,
    unknownPoiIds: hydration.unknownPoiIds,
    usage: totalUsage,
    latencyMs: Math.max(1, Date.now() - startTime),
    model: response2.model,
    promptVersion: repairPromptVersion,
    repairErrors: valResult1.errors
  };
}

