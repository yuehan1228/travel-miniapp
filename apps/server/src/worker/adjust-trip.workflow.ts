import type {
  AdjustTripResponseData,
  TripPlan
} from '@travel-miniapp/schemas';
import type { DatabaseClient } from '../db/client.js';
import { AppError } from '../errors.js';
import { AiLogRepository } from '../logging/ai-log.repository.js';
import { generateTraceId } from '../logging/logger.js';
import { classifyAdjustIntent } from '../modules/ai/adjust-intent.js';
import { findTripVersionByTripIdAndVersion } from '../modules/trips/trip-version.repository.js';
import { findTripById, findTripByIdAndUserId } from '../modules/trips/trip.repository.js';
import type { WeatherService } from '../modules/weather/weather.service.js';
import type { LLMProvider } from '../providers/llm/index.js';
import type { MapProvider } from '../providers/map/map-provider.js';
import type { RouteProvider } from '../providers/route/route-provider.js';
import { runRegenerateDayWorkflow } from './regenerate-day.workflow.js';
import { runReplaceItemWorkflow } from './replace-item.workflow.js';

export interface AdjustTripWorkflowInput {
  tripId: string;
  instruction: string;
  expectedCurrentVersion?: number;
  targetDayIndex?: number;
  userId: string;
  traceId?: string;
}

export interface AdjustTripWorkflowDependencies {
  db: DatabaseClient;
  llmProvider: LLMProvider;
  mapProvider: MapProvider;
  weatherService?: WeatherService;
  routeProvider?: RouteProvider;
  aiLogRepo?: AiLogRepository;
}

export async function runAdjustTripWorkflow(
  input: AdjustTripWorkflowInput,
  dependencies: AdjustTripWorkflowDependencies
): Promise<AdjustTripResponseData> {
  const { db, llmProvider, mapProvider, weatherService, routeProvider } = dependencies;
  const aiLogRepo = dependencies.aiLogRepo ?? new AiLogRepository(db);
  const traceId = input.traceId || generateTraceId();

  // 1. 验证 Trip 存在性与用户权限
  const trip = await findTripByIdAndUserId(db, input.tripId, input.userId);
  if (!trip) {
    const anyTrip = await findTripById(db, input.tripId);
    if (anyTrip) {
      throw new AppError('TRIP_FORBIDDEN', 403, 'Access denied to this trip');
    }
    throw new AppError('TRIP_NOT_FOUND', 404, `Trip ${input.tripId} not found`);
  }

  if (trip.status === 'generating') {
    throw new AppError('TRIP_BUSY', 409, 'Cannot adjust trip while generating');
  }

  // 2. 检查版本基线 (CAS 检查)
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

  // 4. 构建轻量日程摘要用于意图解析
  const daysSummary = baselinePlan.days.map((d) => ({
    dayIndex: d.dayIndex,
    date: d.date,
    items: d.items.map((it) => ({
      clientId: it.clientId,
      name: it.name,
      type: it.type
    }))
  }));

  // 5. 调用 LLM 分类用户调整意图
  const intent = await classifyAdjustIntent(llmProvider, {
    destinationName: trip.destinationName,
    daysSummary,
    userInstruction: input.instruction,
    defaultDayIndex: input.targetDayIndex
  });

  // 6. 分流调度对应受控工作流
  if (intent.action === 'unsupported') {
    throw new AppError(
      'UNSUPPORTED_ADJUSTMENT',
      400,
      intent.explanation ||
        '该调整指令超出当前支持范围，系统支持调整单日节奏、游玩偏好或替换具体景点'
    );
  }

  if (intent.action === 'replace_item') {
    const targetDayIndex = intent.targetDayIndex ?? input.targetDayIndex ?? 1;
    const targetDay =
      baselinePlan.days.find((d) => d.dayIndex === targetDayIndex) ?? baselinePlan.days[0];

    let matchedItem = null;
    if (intent.targetItemNameOrId) {
      const searchKey = intent.targetItemNameOrId.trim();
      matchedItem =
        targetDay.items.find(
          (it) =>
            it.clientId === searchKey ||
            it.poiId === searchKey ||
            it.name === searchKey ||
            it.name.includes(searchKey) ||
            searchKey.includes(it.name)
        ) ?? null;
    }

    if (!matchedItem && targetDay.items.length > 0) {
      // 若未精确匹配到具体地点，则默认取该日第一个 attraction/food 项
      matchedItem =
        targetDay.items.find((it) => it.type === 'attraction' || it.type === 'food') ??
        targetDay.items[0];
    }

    if (matchedItem) {
      const replaceResult = await runReplaceItemWorkflow(
        {
          tripId: trip.id,
          dayIndex: targetDay.dayIndex,
          itemClientId: matchedItem.clientId,
          expectedCurrentVersion: baseVersion,
          preferenceOrRequirement: intent.modifiedRequirements ?? input.instruction,
          userId: input.userId,
          traceId
        },
        {
          db,
          llmProvider,
          mapProvider,
          weatherService,
          routeProvider,
          aiLogRepo
        }
      );

      return {
        tripId: trip.id,
        version: replaceResult.version,
        planSnapshot: replaceResult.planSnapshot,
        appliedAction: 'replace_item',
        summary: `已将「${matchedItem.name}」替换为「${replaceResult.replacedItem.name}」`
      };
    }
  }

  // 默认作为单日重算 / 优化执行 (regenerate_day 或 optimize_day)
  let targetDayIndex = intent.targetDayIndex ?? input.targetDayIndex ?? 1;
  if (targetDayIndex < 1 || targetDayIndex > baselinePlan.days.length) {
    targetDayIndex = 1;
  }

  const combinedReq = [intent.modifiedRequirements, input.instruction]
    .filter(Boolean)
    .join('；');

  const regenResult = await runRegenerateDayWorkflow(
    {
      tripId: trip.id,
      dayIndex: targetDayIndex,
      expectedCurrentVersion: baseVersion,
      additionalRequirements: combinedReq,
      userId: input.userId,
      traceId
    },
    {
      db,
      llmProvider,
      mapProvider,
      weatherService,
      routeProvider,
      aiLogRepo
    }
  );

  return {
    tripId: trip.id,
    version: regenResult.version,
    planSnapshot: regenResult.planSnapshot,
    appliedAction: intent.action === 'optimize_day' ? 'optimize_day' : 'regenerate_day',
    summary: `已根据您的要求「${input.instruction}」优化第${targetDayIndex}天行程`
  };
}

