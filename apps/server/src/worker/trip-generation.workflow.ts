import type {
  Destination,
  Poi,
  PoiCategory,
  RouteLeg,
  TripPlan,
  WeatherInfo
} from '@travel-miniapp/schemas';
import { eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import { trips, type Trip } from '../db/schema/trips.js';
import { AppError } from '../errors.js';
import { findTripById } from '../modules/trips/trip.repository.js';
import { saveTripVersionTransaction } from '../modules/trips/trip-version.repository.js';
import {
  generateAndValidateTripPlan,
  mergeTripConstraints,
  parseRequirements,
  type MergedTripConstraints
} from '../modules/ai/index.js';
import type { LLMProvider } from '../providers/llm/index.js';
import type { MapProvider } from '../providers/map/map-provider.js';
import type { RouteProvider } from '../providers/route/route-provider.js';
import type { WeatherService } from '../modules/weather/weather.service.js';
import { evaluateWeatherConstraints } from '../modules/weather/weather.rules.js';
import type { JobRepository } from './job.repository.js';
import { filterCandidatePois } from '../modules/pois/candidate-filter.js';
import { rankAndSelectCandidates } from '../modules/pois/candidate-score.js';
import { groupPoisByDay } from '../modules/routes/day-grouping.js';
import { STAGE_PROGRESS_MAP } from './generation-stage.js';
import { AiLogRepository } from '../logging/ai-log.repository.js';
import { generateTraceId } from '../logging/logger.js';

export interface TripGenerationWorkflowInput {
  tripId: string;
  jobId?: string;
  traceId?: string;
}

export interface TripGenerationWorkflowDependencies {
  db: DatabaseClient;
  jobRepo?: JobRepository;
  aiLogRepo?: AiLogRepository;
  llmProvider: LLMProvider;
  mapProvider: MapProvider;
  weatherService: WeatherService;
  routeProvider?: RouteProvider;
}

export interface TripGenerationWorkflowResult {
  plan: TripPlan;
  trip: Trip;
  attempts: number;
  repaired: boolean;
  model: string;
  promptVersion: string;
  traceId: string;
}

/**
 * 运行端到端 Trip 生成工作流
 * 严格按照第 11 节 AI Workflow 阶段执行，推进 Job 进度，并记录结构化 AI 审计日志
 */
export async function runTripGenerationWorkflow(
  input: TripGenerationWorkflowInput,
  dependencies: TripGenerationWorkflowDependencies
): Promise<TripGenerationWorkflowResult> {
  const { db, jobRepo, llmProvider, mapProvider, weatherService, routeProvider } = dependencies;
  const aiLogRepo = dependencies.aiLogRepo ?? new AiLogRepository(db);
  const { tripId, jobId } = input;
  const traceId = input.traceId || generateTraceId();

  // 0. 读取 Trip
  const trip = await findTripById(db, tripId);
  if (!trip) {
    throw new AppError('TRIP_NOT_FOUND', 404, `Trip ${tripId} not found`);
  }

  const startDateStr = typeof trip.startDate === 'string' ? trip.startDate : (trip.startDate as any).toISOString().slice(0, 10);
  const endDateStr = typeof trip.endDate === 'string' ? trip.endDate : (trip.endDate as any).toISOString().slice(0, 10);

  // 1. Stage 1: parsing_requirements (15%)
  if (jobRepo && jobId) {
    await jobRepo.updateProgress(jobId, 'parsing_requirements', STAGE_PROGRESS_MAP.parsing_requirements);
  }

  let parsedConstraints = null;
  if (trip.additionalRequirements && trip.additionalRequirements.trim()) {
    try {
      parsedConstraints = await parseRequirements(llmProvider, trip.additionalRequirements);
      await aiLogRepo.recordAiLog({
        traceId,
        tripId,
        jobId,
        operation: 'parse_requirements',
        provider: (llmProvider as any).providerName ?? 'deepseek',
        model: (llmProvider as any).modelName ?? 'deepseek-chat',
        promptVersion: 'req-parser-v1',
        status: 'succeeded',
        contextSummary: {
          destination: trip.destinationName,
          hasAdditionalRequirements: true
        }
      });
    } catch (err: unknown) {
      await aiLogRepo.recordAiLog({
        traceId,
        tripId,
        jobId,
        operation: 'parse_requirements',
        provider: (llmProvider as any).providerName ?? 'deepseek',
        model: (llmProvider as any).modelName ?? 'deepseek-chat',
        promptVersion: 'req-parser-v1',
        status: 'failed',
        errorCode: (err as any)?.code ?? 'PARSE_FAILED',
        contextSummary: {
          destination: trip.destinationName
        }
      });
    }
  }

  const mergedConstraints: MergedTripConstraints = mergeTripConstraints(
    {
      destination: trip.destinationName,
      startDate: startDateStr,
      endDate: endDateStr,
      peopleCount: trip.peopleCount,
      departureCity: trip.departureCity ?? undefined,
      budget: trip.budgetTotal ? Number(trip.budgetTotal) : undefined,
      preferences: (trip.preferences as any) ?? [],
      pace: trip.pace as any,
      transportPreference: trip.transportPreference as any,
      additionalRequirements: trip.additionalRequirements ?? undefined
    },
    parsedConstraints
  );

  // 2. Stage 2: fetching_weather (30%)
  if (jobRepo && jobId) {
    await jobRepo.updateProgress(jobId, 'fetching_weather', STAGE_PROGRESS_MAP.fetching_weather);
  }

  const destination: Destination = await mapProvider.normalizeDestination(trip.destinationName);

  try {
    await db
      .update(trips)
      .set({
        destinationAdcode: destination.adcode,
        destinationCityCode: destination.cityCode,
        destinationLatitude: destination.location.latitude,
        destinationLongitude: destination.location.longitude,
        updatedAt: new Date()
      })
      .where(eq(trips.id, trip.id));
  } catch {
    // 忽略非关键元数据同步异常
  }

  let weatherList: WeatherInfo[] = [];
  try {
    weatherList = await weatherService.getWeather({
      location: destination.location,
      startDate: startDateStr,
      endDate: endDateStr
    });
  } catch {
    // 天气查询优雅降级为空
    weatherList = [];
  }

  const weatherEvaluations = weatherList.map((w) => evaluateWeatherConstraints(w));

  // 3. Stage 3: searching_pois (50%)
  if (jobRepo && jobId) {
    await jobRepo.updateProgress(jobId, 'searching_pois', STAGE_PROGRESS_MAP.searching_pois);
  }

  const targetCategories: PoiCategory[] = [
    'attraction',
    'museum',
    'park',
    'food',
    'shopping',
    'entertainment',
    'landmark'
  ];

  const searchResults = await Promise.allSettled(
    targetCategories.map((category) =>
      mapProvider.searchPois({
        destination: destination.name,
        adcode: destination.adcode,
        category,
        pageSize: 25
      })
    )
  );

  const rawPoisMap = new Map<string, Poi>();
  for (const result of searchResults) {
    if (result.status === 'fulfilled' && Array.isArray(result.value)) {
      for (const poi of result.value) {
        if (poi && poi.providerPoiId && !rawPoisMap.has(poi.providerPoiId)) {
          rawPoisMap.set(poi.providerPoiId, poi);
        }
      }
    }
  }

  let rawPois = Array.from(rawPoisMap.values());
  if (rawPois.length === 0) {
    rawPois = await mapProvider.searchPois({
      destination: destination.name,
      adcode: destination.adcode,
      category: 'attraction',
      pageSize: 25
    });
  }

  const filteredPois = filterCandidatePois(rawPois, {
    targetCityAdcode: destination.adcode,
    targetCityName: destination.name
  });

  const rankedCandidates = rankAndSelectCandidates(filteredPois, {
    preferences: mergedConstraints.preferences,
    weatherEvaluations,
    maxCandidates: 25
  });

  const candidatePois: Poi[] = rankedCandidates.map((c) => c.poi);

  // 4. Stage 4: planning_routes (70%)
  if (jobRepo && jobId) {
    await jobRepo.updateProgress(jobId, 'planning_routes', STAGE_PROGRESS_MAP.planning_routes);
  }

  const startMs = new Date(startDateStr + 'T00:00:00Z').getTime();
  const endMs = new Date(endDateStr + 'T00:00:00Z').getTime();
  const daysCount = Math.max(1, Math.min(10, Math.round((endMs - startMs) / (86400 * 1000)) + 1));

  const dayGrouping = groupPoisByDay({
    daysCount,
    pace: mergedConstraints.pace,
    scoredPois: rankedCandidates
  });

  const routeLegs = new Map<string, RouteLeg>();
  if (routeProvider) {
    for (const day of dayGrouping.days) {
      for (let i = 0; i < day.pois.length - 1; i++) {
        const p1 = day.pois[i].poi;
        const p2 = day.pois[i + 1].poi;
        if (p1.location && p2.location && p1.providerPoiId && p2.providerPoiId) {
          try {
            const leg = await routeProvider.getRoute({
              origin: p1.location,
              destination: p2.location,
              mode: mergedConstraints.transportPreference,
              cityCode: destination.cityCode
            });
            routeLegs.set(`${p1.providerPoiId}->${p2.providerPoiId}`, leg);
          } catch {
            // 忽略单段路线查询失败，自动降级为估算
          }
        }
      }
    }
  }

  // 5. Stage 5: generating_plan (85%)
  if (jobRepo && jobId) {
    await jobRepo.updateProgress(jobId, 'generating_plan', STAGE_PROGRESS_MAP.generating_plan);
  }

  let generationResult;
  try {
    generationResult = await generateAndValidateTripPlan(llmProvider, {
      destination,
      startDate: startDateStr,
      endDate: endDateStr,
      peopleCount: trip.peopleCount,
      budget: trip.budgetTotal ? Number(trip.budgetTotal) : undefined,
      mergedConstraints,
      weatherList,
      weatherEvaluations,
      candidatePois,
      dayGroups: dayGrouping.days,
      routeLegs
    });

    if (!generationResult.repaired) {
      await aiLogRepo.recordAiLog({
        traceId,
        tripId,
        jobId,
        operation: 'generate_trip_plan',
        provider: (llmProvider as any).providerName ?? 'deepseek',
        model: generationResult.model,
        promptVersion: generationResult.promptVersion,
        inputTokens: generationResult.usage.inputTokens,
        outputTokens: generationResult.usage.outputTokens,
        latencyMs: generationResult.latencyMs,
        status: 'succeeded',
        contextSummary: {
          destination: destination.name,
          daysCount,
          attempts: generationResult.attempts,
          repaired: false
        }
      });
    } else {
      await aiLogRepo.recordAiLog({
        traceId,
        tripId,
        jobId,
        operation: 'generate_trip_plan',
        provider: (llmProvider as any).providerName ?? 'deepseek',
        model: generationResult.model,
        promptVersion: generationResult.promptVersion,
        status: 'failed',
        errorCode: 'REPAIR_TRIGGERED',
        contextSummary: {
          destination: destination.name,
          daysCount,
          repairErrors: generationResult.repairErrors?.map((e) => e.code)
        }
      });

      await aiLogRepo.recordAiLog({
        traceId,
        tripId,
        jobId,
        operation: 'repair_trip_plan',
        provider: (llmProvider as any).providerName ?? 'deepseek',
        model: generationResult.model,
        promptVersion: generationResult.promptVersion,
        inputTokens: generationResult.usage.inputTokens,
        outputTokens: generationResult.usage.outputTokens,
        latencyMs: generationResult.latencyMs,
        status: 'succeeded',
        contextSummary: {
          destination: destination.name,
          daysCount,
          attempts: generationResult.attempts,
          repaired: true
        }
      });
    }
  } catch (err: unknown) {
    await aiLogRepo.recordAiLog({
      traceId,
      tripId,
      jobId,
      operation: 'generate_trip_plan',
      provider: (llmProvider as any).providerName ?? 'deepseek',
      model: (llmProvider as any).modelName ?? 'deepseek-chat',
      promptVersion: 'generate-trip-v1',
      status: 'failed',
      errorCode: (err as any)?.code ?? 'AI_FAILED',
      contextSummary: {
        destination: destination.name,
        daysCount
      }
    });
    throw err;
  }

  // 6. Stage 6: validating_saving (95%)
  if (jobRepo && jobId) {
    await jobRepo.updateProgress(jobId, 'validating_saving', STAGE_PROGRESS_MAP.validating_saving);
  }

  // 原子持久化保存为 Version 1 (或目标版本)
  await saveTripVersionTransaction(db, {
    tripId: trip.id,
    plan: generationResult.plan,
    version: (trip.currentVersion || 0) + 1,
    changeType: 'initial',
    promptVersion: generationResult.promptVersion,
    createdBy: trip.userId
  });

  // 7. Succeeded (100%)
  if (jobRepo && jobId) {
    await jobRepo.completeJob(jobId, {
      plan: generationResult.plan,
      attempts: generationResult.attempts,
      repaired: generationResult.repaired,
      usage: generationResult.usage,
      latencyMs: generationResult.latencyMs,
      promptVersion: generationResult.promptVersion
    });
  }

  return {
    plan: generationResult.plan,
    trip,
    attempts: generationResult.attempts,
    repaired: generationResult.repaired,
    model: generationResult.model,
    promptVersion: generationResult.promptVersion,
    traceId
  };
}
