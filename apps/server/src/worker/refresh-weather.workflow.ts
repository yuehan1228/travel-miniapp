import type {
  RefreshWeatherResponseData,
  TripPlan
} from '@travel-miniapp/schemas';
import type { DatabaseClient } from '../db/client.js';
import { AppError } from '../errors.js';
import { createTripVersionCasTransaction, findTripVersionByTripIdAndVersion } from '../modules/trips/trip-version.repository.js';
import { findTripById, findTripByIdAndUserId } from '../modules/trips/trip.repository.js';
import type { WeatherService } from '../modules/weather/weather.service.js';

export interface RefreshWeatherWorkflowInput {
  tripId: string;
  expectedCurrentVersion?: number;
  userId: string;
}

export interface RefreshWeatherWorkflowDependencies {
  db: DatabaseClient;
  weatherService: WeatherService;
}

export async function runRefreshWeatherWorkflow(
  input: RefreshWeatherWorkflowInput,
  dependencies: RefreshWeatherWorkflowDependencies
): Promise<RefreshWeatherResponseData> {
  const { db, weatherService } = dependencies;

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
    throw new AppError('TRIP_BUSY', 409, 'Cannot refresh weather while generating');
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

  // 4. 查询最新的天气数据（强制刷新缓存 forceRefresh: true）
  const freshWeatherContext = await weatherService.getWeatherPlanContext({
    location: baselinePlan.destination.location,
    startDate: baselinePlan.startDate,
    endDate: baselinePlan.endDate,
    forceRefresh: true
  });

  const freshDaily = freshWeatherContext.daily;

  // 5. 对比旧天气与新天气，统计变更的天数
  let updatedCount = 0;
  const oldWeatherMap = new Map((baselinePlan.weather || []).map((w) => [w.date, w]));

  for (const fw of freshDaily) {
    const oldW = oldWeatherMap.get(fw.date);
    if (!oldW) {
      updatedCount++;
    } else if (
      oldW.weatherType !== fw.weatherType ||
      oldW.condition !== fw.condition ||
      oldW.tempMinC !== fw.tempMinC ||
      oldW.tempMaxC !== fw.tempMaxC ||
      oldW.precipitationMm !== fw.precipitationMm
    ) {
      updatedCount++;
    }
  }

  if (updatedCount === 0) {
    return {
      tripId: trip.id,
      version: trip.currentVersion,
      planSnapshot: baselinePlan,
      refreshed: false,
      weatherUpdatedCount: 0,
      notice: '当前天气数据已是最新，无需更新'
    };
  }

  // 6. 构造新的 Plan 快照（更新 weather 列表与天气相关 notices）
  const remainingClimateDates = freshDaily
    .filter((w) => w.weatherType === 'climate_reference')
    .map((w) => w.date);
  const remainingUnavailableDates = freshDaily
    .filter((w) => w.weatherType === 'unavailable')
    .map((w) => w.date);

  const nonWeatherNotices = (baselinePlan.dataNotices || []).filter(
    (n) => n.type !== 'weather_climate_reference' && n.type !== 'weather_unavailable'
  );

  const updatedNotices = [...nonWeatherNotices];
  if (remainingClimateDates.length > 0) {
    updatedNotices.push({
      type: 'weather_climate_reference',
      title: '部分日期采用常年气候参考',
      message: '远期出行日期的天气信息基于历史常年气候参考值，临近出发前请再次刷新。',
      affectedDates: remainingClimateDates
    });
  }
  if (remainingUnavailableDates.length > 0) {
    updatedNotices.push({
      type: 'weather_unavailable',
      title: '部分日期气象数据暂缺',
      message: '所选日期的预报与常年气候数据暂缺，建议临近出行前再次关注。',
      affectedDates: remainingUnavailableDates
    });
  }

  const updatedPlan: TripPlan = {
    ...baselinePlan,
    weather: freshDaily,
    dataNotices: updatedNotices
  };

  // 7. CAS 事务原子写入新版本快照
  const nextVersion = baseVersion + 1;
  await createTripVersionCasTransaction(db, {
    tripId: trip.id,
    expectedCurrentVersion: baseVersion,
    plan: updatedPlan,
    changeType: 'adjust',
    sourceVersion: baseVersion,
    promptVersion: baselineVersionRecord.promptVersion,
    createdBy: input.userId,
    requestSnapshot: {
      action: 'refresh_weather',
      weatherUpdatedCount: updatedCount
    }
  });

  return {
    tripId: trip.id,
    version: nextVersion,
    planSnapshot: updatedPlan,
    refreshed: true,
    weatherUpdatedCount: updatedCount,
    notice: `已成功刷新 ${updatedCount} 天的天气数据`
  };
}
