import {
  TripItemSchema,
  type Poi,
  type PoiCategory,
  type ReplaceItemResponseData,
  type RouteLeg,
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
  buildReplaceItemPrompt,
  type ReplaceItemPromptContext
} from '../modules/ai/prompts/replace-item.prompt.js';
import { filterCandidatePois } from '../modules/pois/candidate-filter.js';
import { calculateHaversineDistance } from '../modules/routes/haversine.js';
import {
  createTripVersionCasTransaction,
  findTripVersionByTripIdAndVersion
} from '../modules/trips/trip-version.repository.js';
import { findTripById, findTripByIdAndUserId } from '../modules/trips/trip.repository.js';
import type { WeatherService } from '../modules/weather/weather.service.js';
import type { LLMProvider } from '../providers/llm/index.js';
import type { MapProvider } from '../providers/map/map-provider.js';
import type { RouteProvider } from '../providers/route/route-provider.js';

export interface ReplaceItemWorkflowInput {
  tripId: string;
  dayIndex: number;
  itemClientId: string;
  expectedCurrentVersion?: number;
  preferenceOrRequirement?: string;
  userId: string;
  traceId?: string;
}

export interface ReplaceItemWorkflowDependencies {
  db: DatabaseClient;
  llmProvider: LLMProvider;
  mapProvider: MapProvider;
  weatherService?: WeatherService;
  routeProvider?: RouteProvider;
  aiLogRepo?: AiLogRepository;
}

export async function runReplaceItemWorkflow(
  input: ReplaceItemWorkflowInput,
  dependencies: ReplaceItemWorkflowDependencies
): Promise<ReplaceItemResponseData> {
  const { db, llmProvider, mapProvider, routeProvider } = dependencies;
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

  // 4. 寻找目标日与目标行程项
  const targetDay = baselinePlan.days.find((d) => d.dayIndex === input.dayIndex);
  if (!targetDay) {
    throw new AppError('DAY_NOT_FOUND', 400, `Day index ${input.dayIndex} not found in trip schedule`);
  }

  const itemIndex = targetDay.items.findIndex(
    (it) => it.clientId === input.itemClientId || it.poiId === input.itemClientId
  );
  if (itemIndex === -1) {
    throw new AppError('ITEM_NOT_FOUND', 404, `Item ${input.itemClientId} not found in day ${input.dayIndex}`);
  }

  const itemToReplace = targetDay.items[itemIndex];

  // 5. 提取全行程已使用的 POI（去重与排除）
  const allOtherItems = baselinePlan.days
    .flatMap((d) => d.items)
    .filter((it) => it !== itemToReplace && it.clientId !== itemToReplace.clientId);

  const usedPoiNamesInTrip = allOtherItems.map((it) => it.name);
  const usedPoiIdsInTrip = new Set(
    allOtherItems.map((it) => it.poiId).filter((id): id is string => Boolean(id))
  );

  // 排除当前被替换项自身
  if (itemToReplace.poiId) usedPoiIdsInTrip.add(itemToReplace.poiId);
  usedPoiNamesInTrip.push(itemToReplace.name);

  // 6. 提取前后相邻活动
  const prevItem = itemIndex > 0 ? targetDay.items[itemIndex - 1] : null;
  const nextItem = itemIndex < targetDay.items.length - 1 ? targetDay.items[itemIndex + 1] : null;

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

  // 8. 检索候选 POI，并按同类偏好及周边空间距离排序
  const targetCategories: PoiCategory[] =
    itemToReplace.type === 'food'
      ? ['food']
      : ['attraction', 'museum', 'park', 'landmark', 'entertainment'];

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
      category: itemToReplace.type === 'food' ? 'food' : 'attraction',
      pageSize: 25
    });
  }

  const filteredPois = filterCandidatePois(rawPois, {
    targetCityAdcode: destinationAdcode,
    targetCityName: destinationName
  }).filter((p) => {
    const id = p.id ?? p.providerPoiId;
    return !usedPoiIdsInTrip.has(id) && !usedPoiNamesInTrip.includes(p.name);
  });

  if (filteredPois.length === 0) {
    throw new AppError('NO_CANDIDATE_POI', 400, 'No candidate POI available for replacement in this area');
  }

  // 优先同类候选 (如餐饮优先替换餐饮，景点优先替换景点)
  const isFood = itemToReplace.type === 'food';
  const sameCategoryPois = filteredPois.filter((p) =>
    isFood ? p.category === 'food' : p.category !== 'food'
  );
  const otherCategoryPois = filteredPois.filter((p) =>
    isFood ? p.category !== 'food' : p.category === 'food'
  );
  const categorizedCandidates =
    sameCategoryPois.length > 0 ? [...sameCategoryPois, ...otherCategoryPois] : filteredPois;

  // 计算与被替换地点或相邻地点的空间距离
  const anchorLocation =
    itemToReplace.location ??
    prevItem?.location ??
    nextItem?.location ?? {
      latitude: trip.destinationLatitude || baselinePlan.destination?.location?.latitude || 0,
      longitude: trip.destinationLongitude || baselinePlan.destination?.location?.longitude || 0
    };

  const scoredCandidates = categorizedCandidates.map((poi) => {
    const dist =
      anchorLocation && poi.location
        ? calculateHaversineDistance(anchorLocation, poi.location)
        : 0;
    return { poi, distanceMeters: dist };
  });

  // 按距离由近及远、评分由高到低排序
  scoredCandidates.sort((a, b) => {
    if (Math.abs(a.distanceMeters - b.distanceMeters) > 500) {
      return a.distanceMeters - b.distanceMeters;
    }
    return (b.poi.rating ?? 4.0) - (a.poi.rating ?? 4.0);
  });

  const candidatePois: Poi[] = scoredCandidates.slice(0, 15).map((sc) => sc.poi);

  if (candidatePois.length === 0) {
    throw new AppError('NO_CANDIDATE_POI', 400, 'No candidate POI available for replacement');
  }

  // 9. 组装替换 Prompt 并请求 LLM
  const promptContext: ReplaceItemPromptContext = {
    destination: {
      name: destinationName,
      adcode: destinationAdcode || '000000',
      cityCode: destinationCityCode || '0000'
    },
    dayIndex: input.dayIndex,
    date: targetDay.date,
    itemToReplace: {
      clientId: itemToReplace.clientId,
      name: itemToReplace.name,
      type: itemToReplace.type,
      startTime: itemToReplace.startTime,
      endTime: itemToReplace.endTime,
      address: itemToReplace.address ?? undefined,
      recommendationReason: itemToReplace.recommendationReason
    },
    previousItem: prevItem
      ? {
          name: prevItem.name,
          type: prevItem.type,
          endTime: prevItem.endTime,
          address: prevItem.address ?? undefined
        }
      : null,
    nextItem: nextItem
      ? {
          name: nextItem.name,
          type: nextItem.type,
          startTime: nextItem.startTime,
          address: nextItem.address ?? undefined
        }
      : null,
    weather: targetDayWeather,
    usedPoiNamesInTrip,
    allowedCandidatePois: candidatePois.map((p) => {
      const dist =
        anchorLocation && p.location
          ? calculateHaversineDistance(anchorLocation, p.location)
          : undefined;
      return {
        id: p.id ?? p.providerPoiId,
        name: p.name,
        category: p.category,
        address: p.address,
        rating: p.rating,
        distanceMeters: dist
      };
    }),
    preferenceOrRequirement: input.preferenceOrRequirement ?? null
  };

  const { systemPrompt, userPrompt, promptVersion } = buildReplaceItemPrompt(promptContext);

  let generatedItem: TripItem;
  try {
    const response = await llmProvider.generateStructured<TripItem>({
      operation: 'generate_trip',
      systemPrompt,
      userPrompt,
      schema: TripItemSchema,
      schemaName: 'trip_item',
      temperature: 0.2
    });

    generatedItem = response.data;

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
        operationType: 'replace_item',
        dayIndex: input.dayIndex,
        itemClientId: input.itemClientId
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
        operationType: 'replace_item',
        dayIndex: input.dayIndex,
        itemClientId: input.itemClientId
      }
    });
    throw err;
  }

  // 10. 事实回填与白名单对齐（严禁编造名称）
  const poiMap = new Map<string, Poi>();
  for (const p of candidatePois) {
    if (p.id) poiMap.set(p.id, p);
    if (p.providerPoiId) poiMap.set(p.providerPoiId, p);
    poiMap.set(p.name, p);
  }

  const matchedPoi =
    (generatedItem.poiId ? poiMap.get(generatedItem.poiId) : null) ??
    poiMap.get(generatedItem.name) ??
    candidatePois[0];

  const businessHoursStatus =
    generatedItem.businessHoursStatus ??
    (matchedPoi.businessHours ? 'verified' : 'unknown');

  const hydratedItem: TripItem = {
    clientId: itemToReplace.clientId,
    type: generatedItem.type || (matchedPoi.category === 'food' ? 'food' : 'attraction'),
    poiId: matchedPoi.id ?? matchedPoi.providerPoiId,
    name: matchedPoi.name,
    startTime: itemToReplace.startTime,
    endTime: itemToReplace.endTime,
    description: generatedItem.description || matchedPoi.description || '',
    recommendationReason:
      generatedItem.recommendationReason || matchedPoi.description || `精选推荐：${matchedPoi.name}`,
    address: matchedPoi.address ?? itemToReplace.address,
    location: matchedPoi.location ?? itemToReplace.location,
    estimatedCostCny: generatedItem.estimatedCostCny ?? itemToReplace.estimatedCostCny ?? 0,
    costBasis: generatedItem.costBasis ?? 'model_estimate',
    businessHoursStatus,
    tips:
      generatedItem.tips && generatedItem.tips.length > 0
        ? generatedItem.tips
        : matchedPoi.tags && matchedPoi.tags.length > 0
          ? matchedPoi.tags
          : ['建议出行前核实开放时间']
  };

  // 11. 只重算前后两段路线和受影响项目
  const updatedItems = [...targetDay.items];

  // 11a. 前一段路线：prevItem -> hydratedItem
  if (itemIndex > 0 && prevItem?.location && hydratedItem.location) {
    let legToNew: RouteLeg | undefined;
    if (routeProvider) {
      try {
        legToNew = await routeProvider.getRoute({
          origin: prevItem.location,
          destination: hydratedItem.location,
          mode: trip.transportPreference as any,
          cityCode: trip.destinationCityCode
        });
      } catch {
        // 路线服务异常降级为距离估算
      }
    }
    if (!legToNew) {
      const dist = calculateHaversineDistance(prevItem.location, hydratedItem.location);
      legToNew = {
        mode: trip.transportPreference as any,
        distanceMeters: dist,
        durationMinutes: null,
        source: 'estimated_distance_only'
      };
    }
    updatedItems[itemIndex - 1] = {
      ...updatedItems[itemIndex - 1],
      transportToNext: legToNew
    };
  }

  // 11b. 后一段路线：hydratedItem -> nextItem
  if (itemIndex < updatedItems.length - 1 && nextItem?.location && hydratedItem.location) {
    let legFromNew: RouteLeg | undefined;
    if (routeProvider) {
      try {
        legFromNew = await routeProvider.getRoute({
          origin: hydratedItem.location,
          destination: nextItem.location,
          mode: trip.transportPreference as any,
          cityCode: trip.destinationCityCode
        });
      } catch {
        // 路线服务异常降级为距离估算
      }
    }
    if (!legFromNew) {
      const dist = calculateHaversineDistance(hydratedItem.location, nextItem.location);
      legFromNew = {
        mode: trip.transportPreference as any,
        distanceMeters: dist,
        durationMinutes: null,
        source: 'estimated_distance_only'
      };
    }
    hydratedItem.transportToNext = legFromNew;
  } else {
    hydratedItem.transportToNext = undefined;
  }

  updatedItems[itemIndex] = hydratedItem;

  const updatedDay: TripDay = {
    ...targetDay,
    items: updatedItems
  };

  // 12. 重新组装全量 TripPlan：其他天保持 100% 不变
  const updatedDays = baselinePlan.days.map((d) =>
    d.dayIndex === input.dayIndex ? updatedDay : d
  );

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
      perPersonEstimatedCny:
        trip.peopleCount > 0 ? Math.round(totalEstimatedCny / trip.peopleCount) : undefined
    }
  };

  // 13. CAS 事务写入新版本
  const newVersionRecord = await createTripVersionCasTransaction(db, {
    tripId: trip.id,
    expectedCurrentVersion: baseVersion,
    plan: updatedPlan,
    changeType: 'replace_item',
    sourceVersion: baseVersion,
    promptVersion,
    createdBy: input.userId
  });

  return {
    tripId: trip.id,
    version: newVersionRecord.version,
    planSnapshot: updatedPlan,
    replacedItem: hydratedItem
  };
}
