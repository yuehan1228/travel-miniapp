import {
  TripPlanSchema,
  type AccommodationSuggestion,
  type Destination,
  type Poi,
  type RouteLeg,
  type TripPlan,
  type WeatherInfo
} from '@travel-miniapp/schemas';
import type { LLMProvider, LLMUsage } from '../../providers/llm/index.js';
import type { WeatherConstraintEvaluation } from '../weather/weather.rules.js';
import type { DayGroup } from '../routes/day-grouping.js';
import type { MergedTripConstraints } from './constraint-merge.js';
import { buildTripGenerationContext } from './context-builder.js';
import { hydrateTripPlanFacts } from './fact-hydrator.js';
import { buildTripGenerationPrompt } from './prompts/generate-trip.js';

export interface TripGenerationOptions {
  destination: Destination;
  startDate: string;
  endDate: string;
  peopleCount: number;
  budget?: number;
  mergedConstraints: MergedTripConstraints;
  weatherList?: WeatherInfo[];
  weatherEvaluations?: WeatherConstraintEvaluation[];
  accommodationSuggestions?: AccommodationSuggestion[];
  candidatePois?: Poi[];
  dayGroups?: DayGroup[];
  routeLegs?: Map<string, RouteLeg> | Record<string, RouteLeg>;
  temperature?: number;
  model?: string;
  maxCandidates?: number;
}

export interface TripGenerationResult {
  plan: TripPlan;
  rawPlan: TripPlan;
  unknownPoiIds: string[];
  usage: LLMUsage;
  latencyMs: number;
  model: string;
  promptVersion: string;
}

/**
 * 调度 LLM 生成 TripPlan 候选结构并执行确定性事实回填与预算重算
 */
export async function generateTripPlan(
  llmProvider: LLMProvider,
  options: TripGenerationOptions
): Promise<TripGenerationResult> {
  // 1. 构建去敏精简事实 Context
  const context = buildTripGenerationContext(options);

  // 2. 组装版本化 Prompt
  const { systemPrompt, userPrompt, promptVersion } = buildTripGenerationPrompt(context);

  // 3. 调用 LLMProvider 进行结构化输出
  const response = await llmProvider.generateStructured<TripPlan>({
    operation: 'generate_trip',
    systemPrompt,
    userPrompt,
    schema: TripPlanSchema,
    schemaName: 'trip_plan',
    temperature: options.temperature ?? 0.2,
    model: options.model
  });

  // 4. 执行事实回填（POI 坐标/名称、路线、天气、预算重算）
  const hydration = hydrateTripPlanFacts({
    rawPlan: response.data,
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

  return {
    plan: hydration.plan,
    rawPlan: response.data,
    unknownPoiIds: hydration.unknownPoiIds,
    usage: response.usage,
    latencyMs: response.latencyMs,
    model: response.model,
    promptVersion
  };
}

