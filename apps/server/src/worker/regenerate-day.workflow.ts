import {
  TripDaySchema,
  type Poi,
  type PoiCategory,
  type RegenerateDayResponseData,
  type TripDay,
  type TripItem,
  type TripPlan,
  type WeatherInfo
} from '@travel-miniapp/schemas';
import type { DatabaseClient } from '../db/client.js';
import { AppError } from '../errors.js';
import { AiLogRepository } from '../logging/ai-log.repository.js';
import { generateTraceId } from '../logging/logger.js';
import {
  buildRegenerateDayPrompt,
  type RegenerateDayPromptContext
} from '../modules/ai/prompts/regenerate-day.prompt.js';
import { filterCandidatePois } from '../modules/pois/candidate-filter.js';
import {
  createTripVersionCasTransaction,
  findTripVersionByTripIdAndVersion
} from '../modules/trips/trip-version.repository.js';
import { findTripById, findTripByIdAndUserId } from '../modules/trips/trip.repository.js';
import type { WeatherService } from '../modules/weather/weather.service.js';
import type { LLMProvider } from '../providers/llm/index.js';
import type { MapProvider } from '../providers/map/map-provider.js';
import type { RouteProvider } from '../providers/route/route-provider.js';

export interface RegenerateDayWorkflowInput {
  tripId: string;
  dayIndex: number;
  expectedCurrentVersion?: number;
  additionalRequirements?: string;
  userId: string;
  traceId?: string;
}

export interface RegenerateDayWorkflowDependencies {
  db: DatabaseClient;
  llmProvider: LLMProvider;
  mapProvider: MapProvider;
  weatherService?: WeatherService;
  routeProvider?: RouteProvider;
  aiLogRepo?: AiLogRepository;
}

export async function runRegenerateDayWorkflow(
  input: RegenerateDayWorkflowInput,
  dependencies: RegenerateDayWorkflowDependencies
): Promise<RegenerateDayResponseData> {
  const { db, llmProvider, mapProvider } = dependencies;
  const aiLogRepo = dependencies.aiLogRepo ?? new AiLogRepository(db);
  const traceId = input.traceId || generateTraceId();

  // 1. 验证 Trip 存在性与用户所有权
  const trip = await findTripByIdAndUserId(db, input.tripId, input.userId);
  if (!trip) {
    const anyTrip = await findTripById(db, input.tripId);
    if (anyTrip) {
      throw new AppError('TRIP_FORBIDDEN', 403, 'Access denied to this trip');
    }
    throw new AppError('TRIP_NOT_FOUND', 404, `Trip ${input.tripId} not found`);
  }

  if (trip.status === 'generating') {
    throw new AppError('TRIP_BUSY', 409, 'Cannot modify trip while generating');
  }

  // 2. 检查版本基线 (Compare-And-Set 检查)
  const baseVersion = input.expectedCurrentVersion ?? trip.currentVersion;
  if (baseVersion !== trip.currentVersion) {
    throw new AppError(
      'VERSION_CONFLICT',
      409,
      `Version conflict: trip current version is ${trip.currentVersion}, expected ${baseVersion}`
    );
  }

  if (baseVersion === 0) {
    throw new AppError('TRIP_NOT_READY', 400, 'Trip has no generated plan yet');
  }

  // 3. 读取基线版本的完整 planSnapshot
  const baselineVersionRecord = await findTripVersionByTripIdAndVersion(db, input.tripId, baseVersion);
  if (!baselineVersionRecord || !baselineVersionRecord.planSnapshot) {
    throw new AppError('VERSION_NOT_FOUND', 404, `Baseline version ${baseVersion} not found`);
  }

  const baselinePlan = baselineVersionRecord.planSnapshot as TripPlan;

  // 4. 寻找目标日
  const targetDay = baselinePlan.days.find((d) => d.dayIndex === input.dayIndex);
  if (!targetDay) {
    throw new AppError('DAY_NOT_FOUND', 400, `Day index ${input.dayIndex} not found in trip schedule`);
  }

  // 5. 提取其他日已使用的 POI（去重与排除）
  const otherDays = baselinePlan.days.filter((d) => d.dayIndex !== input.dayIndex);
  const usedPoiNamesInOtherDays = otherDays.flatMap((d) => d.items.map((it) => it.name));
  const usedPoiIdsInOtherDays = new Set(
    otherDays.flatMap((d) => d.items.map((it) => it.poiId).filter((id): id is string => Boolean(id)))
  );

  // 6. 提取前后邻近边界
  const prevDay = baselinePlan.days.find((d) => d.dayIndex === input.dayIndex - 1);
  const nextDay = baselinePlan.days.find((d) => d.dayIndex === input.dayIndex + 1);

  const previousDayBoundary =
    prevDay && prevDay.items.length > 0
      ? {
          name: prevDay.items[prevDay.items.length - 1].name,
          type: prevDay.items[prevDay.items.length - 1].type,
          endTime: prevDay.items[prevDay.items.length - 1].endTime,
          address: prevDay.items[prevDay.items.length - 1].address ?? undefined
        }
      : null;

  const nextDayBoundary =
    nextDay && nextDay.items.length > 0
      ? {
          name: nextDay.items[0].name,
          type: nextDay.items[0].type,
          startTime: nextDay.items[0].startTime,
          address: nextDay.items[0].address ?? undefined
        }
      : null;

  // 7. 查询目标日天气
  const targetDayWeather: WeatherInfo | null =
    baselinePlan.weather?.find((w) => w.date === targetDay.date) ?? null;

  const destinationName = baselinePlan.destination?.name || trip.destinationName;
  const destinationAdcode =
    baselinePlan.destination?.adcode && baselinePlan.destination.adcode !== '000000'
      ? baselinePlan.destination.adcode
      : trip.destinationAdcode && trip.destinationAdcode !== '000000'
        ? trip.destinationAdcode
        : undefined;
  const destinationCityCode =
    baselinePlan.destination?.cityCode && baselinePlan.destination.cityCode !== '0000'
      ? baselinePlan.destination.cityCode
      : trip.destinationCityCode && trip.destinationCityCode !== '0000'
        ? trip.destinationCityCode
        : undefined;

  // 8. 检索候选 POI，排除其他日已使用的 POI
  const targetCategories: PoiCategory[] = ['attraction', 'museum', 'park', 'food', 'landmark'];
  const searchResults = await Promise.allSettled(
    targetCategories.map((category) =>
      mapProvider.searchPois({
        destination: destinationName,
        adcode: destinationAdcode,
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
      destination: destinationName,
      adcode: destinationAdcode,
      category: 'attraction',
      pageSize: 25
    });
  }

  const filteredPois = filterCandidatePois(rawPois, {
    targetCityAdcode: destinationAdcode,
    targetCityName: destinationName
  }).filter((p) => {
    const id = p.id ?? p.providerPoiId;
    return !usedPoiIdsInOtherDays.has(id) && !usedPoiNamesInOtherDays.includes(p.name);
  });

  const candidatePois: Poi[] = filteredPois.slice(0, 20);

  // 9. 组装单日重算 Prompt 并请求 LLM
  const promptContext: RegenerateDayPromptContext = {
    destination: {
      name: destinationName,
      adcode: destinationAdcode || '000000',
      cityCode: destinationCityCode || '0000'
    },
    dayIndex: input.dayIndex,
    date: targetDay.date,
    pace: trip.pace,
    transportPreference: trip.transportPreference,
    peopleCount: trip.peopleCount,
    weather: targetDayWeather,
    previousDayBoundary,
    nextDayBoundary,
    usedPoiNamesInOtherDays,
    allowedCandidatePois: candidatePois.map((p) => ({
      id: p.id ?? p.providerPoiId,
      name: p.name,
      category: p.category,
      address: p.address,
      rating: p.rating
    })),
    additionalRequirements: input.additionalRequirements ?? trip.additionalRequirements ?? null
  };

  const { systemPrompt, userPrompt, promptVersion } = buildRegenerateDayPrompt(promptContext);

  let generatedDay: TripDay;
  try {
    const response = await llmProvider.generateStructured<TripDay>({
      operation: 'generate_trip',
      systemPrompt,
      userPrompt,
      schema: TripDaySchema,
      schemaName: 'trip_day',
      temperature: 0.2
    });

    generatedDay = response.data;

    await aiLogRepo.recordAiLog({
      traceId,
      tripId: trip.id,
      operation: 'generate_trip_plan',
      provider: (llmProvider as any).providerName ?? 'deepseek',
      model: response.model,
      promptVersion,
      inputTokens: response.usage.inputTokens,
      outputTokens: response.usage.outputTokens,
      latencyMs: response.latencyMs,
      status: 'succeeded',
      contextSummary: {
        operationType: 'regenerate_day',
        dayIndex: input.dayIndex,
        date: targetDay.date
      }
    });
  } catch (err: unknown) {
    await aiLogRepo.recordAiLog({
      traceId,
      tripId: trip.id,
      operation: 'generate_trip_plan',
      provider: (llmProvider as any).providerName ?? 'deepseek',
      model: (llmProvider as any).modelName ?? 'deepseek-chat',
      promptVersion,
      status: 'failed',
      errorCode: (err as any)?.code ?? 'AI_FAILED',
      contextSummary: {
        operationType: 'regenerate_day',
        dayIndex: input.dayIndex,
        date: targetDay.date
      }
    });
    throw err;
  }

  // 10. 事实回填与规范化
  const poiMap = new Map<string, Poi>();
  for (const p of candidatePois) {
    if (p.id) poiMap.set(p.id, p);
    if (p.providerPoiId) poiMap.set(p.providerPoiId, p);
    poiMap.set(p.name, p);
  }

  const hydratedItems: TripItem[] = (generatedDay.items || []).map((item, idx) => {
    const matchedPoi = (item.poiId ? poiMap.get(item.poiId) : null) ?? poiMap.get(item.name);
    return {
      clientId: item.clientId || `item-${input.dayIndex}-${idx + 1}`,
      type: item.type ?? 'attraction',
      poiId: matchedPoi?.id ?? matchedPoi?.providerPoiId ?? item.poiId,
      name: matchedPoi?.name ?? item.name,
      startTime: item.startTime || '09:00',
      endTime: item.endTime || '11:00',
      description: item.description || '',
      recommendationReason: item.recommendationReason || matchedPoi?.description || item.name,
      address: matchedPoi?.address ?? item.address,
      location: matchedPoi?.location ?? item.location,
      estimatedCostCny: item.estimatedCostCny ?? 0,
      costBasis: item.costBasis ?? 'unknown',
      businessHoursStatus: item.businessHoursStatus ?? 'verified',
      transportToNext: item.transportToNext,
      tips: item.tips || []
    };
  });

  const hydratedDay: TripDay = {
    dayIndex: input.dayIndex,
    date: targetDay.date,
    weatherDate: targetDay.weatherDate ?? targetDay.date,
    summary: generatedDay.summary || `第${input.dayIndex}天：${trip.destinationName}精彩行程`,
    items: hydratedItems
  };

  // 11. 重新组装全量 TripPlan：非目标日 100% 保持不变
  const updatedDays = baselinePlan.days.map((d) => (d.dayIndex === input.dayIndex ? hydratedDay : d));

  // 重新计算总预算
  let totalEstimatedCny = 0;
  for (const d of updatedDays) {
    for (const it of d.items) {
      totalEstimatedCny += it.estimatedCostCny ?? 0;
    }
  }

  const updatedPlan: TripPlan = {
    ...baselinePlan,
    days: updatedDays,
    budget: {
      ...baselinePlan.budget,
      totalEstimatedCny: Math.max(totalEstimatedCny, baselinePlan.budget?.totalEstimatedCny ?? 0),
      perPersonEstimatedCny: trip.peopleCount > 0 ? Math.round(totalEstimatedCny / trip.peopleCount) : undefined
    }
  };

  // 12. CAS 事务写入新版本
  const newVersionRecord = await createTripVersionCasTransaction(db, {
    tripId: trip.id,
    expectedCurrentVersion: baseVersion,
    plan: updatedPlan,
    changeType: 'regenerate_day',
    sourceVersion: baseVersion,
    promptVersion,
    createdBy: input.userId
  });

  return {
    tripId: trip.id,
    version: newVersionRecord.version,
    planSnapshot: updatedPlan
  };
}
