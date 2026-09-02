import type { Poi, PoiCategory } from '@travel-miniapp/schemas';

export interface CandidateFilterOptions {
  targetCityAdcode?: string;
  targetCityName?: string;
  allowedCategories?: PoiCategory[];
  excludedKeywords?: string[];
}

export const DEFAULT_EXCLUDED_KEYWORDS = [
  '公厕',
  '公共厕所',
  '卫生间',
  '加油站',
  '加气站',
  '充电站',
  '洗车',
  '汽车维修',
  '汽修',
  '驾校',
  '工业园',
  '工业区',
  '物流园',
  '建材城',
  '五金',
  '垃圾转运',
  '殡仪馆',
  '公墓',
  '陵园'
];

export const CLOSED_STATUS_KEYWORDS = [
  '暂停营业',
  '已关闭',
  '永久停业',
  '暂停开放',
  '已停业',
  '装修中',
  '歇业'
];

export function filterCandidatePois(
  rawPois: Poi[],
  options: CandidateFilterOptions = {}
): Poi[] {
  const excludedKeywords = options.excludedKeywords ?? DEFAULT_EXCLUDED_KEYWORDS;
  const seenPoiIds = new Set<string>();
  const seenNameCoords = new Set<string>();
  const filtered: Poi[] = [];

  for (const poi of rawPois) {
    // 1. 坐标合法性检查
    if (
      !poi.location ||
      typeof poi.location.latitude !== 'number' ||
      typeof poi.location.longitude !== 'number' ||
      isNaN(poi.location.latitude) ||
      isNaN(poi.location.longitude) ||
      poi.location.latitude < -90 ||
      poi.location.latitude > 90 ||
      poi.location.longitude < -180 ||
      poi.location.longitude > 180
    ) {
      continue;
    }

    // 2. 城市匹配（如果指定有效 adcode）
    if (
      options.targetCityAdcode &&
      options.targetCityAdcode !== '000000' &&
      poi.cityAdcode &&
      poi.cityAdcode !== options.targetCityAdcode
    ) {
      // 若前两位省份代码不同，直接剔除
      if (poi.cityAdcode.slice(0, 2) !== options.targetCityAdcode.slice(0, 2)) {
        continue;
      }
    }

    // 3. 类别白名单（如果指定）
    if (options.allowedCategories && options.allowedCategories.length > 0) {
      if (!options.allowedCategories.includes(poi.category)) {
        continue;
      }
    }

    // 4. 黑名单关键词过滤（名称或 tags 中包含）
    const poiText = `${poi.name} ${(poi.tags || []).join(' ')} ${poi.address || ''}`;
    const hasExcludedKeyword = excludedKeywords.some((kw) => poiText.includes(kw));
    if (hasExcludedKeyword) {
      continue;
    }

    // 5. 停业/关闭状态过滤
    const businessText = `${poi.name} ${(poi.tags || []).join(' ')} ${typeof poi.businessHours === 'string' ? poi.businessHours : ''}`;
    const isClosed = CLOSED_STATUS_KEYWORDS.some((kw) => businessText.includes(kw));
    if (isClosed) {
      continue;
    }

    // 6. 去重：基于 providerPoiId
    if (poi.providerPoiId) {
      if (seenPoiIds.has(poi.providerPoiId)) {
        continue;
      }
      seenPoiIds.add(poi.providerPoiId);
    }

    // 7. 去重：基于 (名称 + 粗略坐标经纬度2位小数)
    const nameCoordKey = `${poi.name.trim().toLowerCase()}_${poi.location.longitude.toFixed(2)},${poi.location.latitude.toFixed(2)}`;
    if (seenNameCoords.has(nameCoordKey)) {
      continue;
    }
    seenNameCoords.add(nameCoordKey);

    filtered.push(poi);
  }

  return filtered;
}

