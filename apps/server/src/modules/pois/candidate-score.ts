import type { Poi, PoiCategory, UserPreference } from '@travel-miniapp/schemas';
import type { WeatherConstraintEvaluation } from '../weather/weather.rules.js';

export interface CandidateScoreOptions {
  preferences?: UserPreference[];
  weatherEvaluations?: WeatherConstraintEvaluation[];
  maxCandidates?: number;
}

export interface ScoreBreakdown {
  preference: number;
  quality: number;
  weather: number;
  specialGroup: number;
  diversity: number;
}

export interface ScoredPoiCandidate {
  poi: Poi;
  totalScore: number;
  scoreBreakdown: ScoreBreakdown;
  reasons: string[];
}

const CATEGORY_PREFERENCE_MAP: Record<PoiCategory, UserPreference[]> = {
  attraction: ['culture', 'history', 'nature', 'photography', 'family', 'relaxation'],
  museum: ['culture', 'history', 'family'],
  park: ['nature', 'family', 'relaxation', 'photography'],
  food: ['food', 'nightlife'],
  shopping: ['shopping', 'nightlife'],
  entertainment: ['nightlife', 'family', 'relaxation'],
  transport_hub: [],
  landmark: ['photography', 'culture', 'history'],
  other: []
};

const INDOOR_CATEGORIES: PoiCategory[] = ['museum', 'shopping', 'entertainment', 'food'];

export function scorePoi(
  poi: Poi,
  options: CandidateScoreOptions = {}
): ScoredPoiCandidate {
  const preferences = options.preferences ?? [];
  const weatherEvaluations = options.weatherEvaluations ?? [];
  const reasons: string[] = [];

  // 1. 偏好匹配分 (Preference Score, 满分 35)
  let preferenceScore = 0;
  if (preferences.length === 0) {
    preferenceScore = 20;
    reasons.push('通用偏好基准分 (+20)');
  } else {
    let matchCount = 0;
    const relatedPrefs = CATEGORY_PREFERENCE_MAP[poi.category] || [];

    for (const pref of preferences) {
      const tagText = `${poi.name} ${(poi.tags || []).join(' ')}`;
      let matched = false;

      if (relatedPrefs.includes(pref)) {
        matched = true;
      } else if (pref === 'food' && (tagText.includes('美食') || tagText.includes('小吃') || tagText.includes('火锅') || tagText.includes('餐厅'))) {
        matched = true;
      } else if ((pref === 'culture' || pref === 'history') && (tagText.includes('历史') || tagText.includes('古') || tagText.includes('文化') || tagText.includes('遗址') || tagText.includes('博物馆'))) {
        matched = true;
      } else if (pref === 'nature' && (tagText.includes('自然') || tagText.includes('风光') || tagText.includes('山') || tagText.includes('湖') || tagText.includes('林'))) {
        matched = true;
      } else if (pref === 'family' && (tagText.includes('亲子') || tagText.includes('儿童') || tagText.includes('乐园') || tagText.includes('大熊猫') || tagText.includes('动物园') || tagText.includes('科技馆'))) {
        matched = true;
      } else if (pref === 'photography' && (tagText.includes('出片') || tagText.includes('夜景') || tagText.includes('拍照') || tagText.includes('观景') || tagText.includes('地标'))) {
        matched = true;
      } else if (pref === 'nightlife' && (tagText.includes('夜市') || tagText.includes('酒吧') || tagText.includes('灯会') || tagText.includes('夜游'))) {
        matched = true;
      } else if (pref === 'relaxation' && (tagText.includes('休') || tagText.includes('茶馆') || tagText.includes('度假') || tagText.includes('温泉'))) {
        matched = true;
      }

      if (matched) {
        matchCount++;
      }
    }

    if (matchCount > 0) {
      preferenceScore = Math.min(35, 20 + matchCount * 7.5);
      reasons.push(`契合用户出行偏好 (${matchCount}项匹配, +${preferenceScore.toFixed(1)})`);
    } else {
      preferenceScore = 12;
      reasons.push('偏好基础分 (+12)');
    }
  }

  // 2. 基础质量/热度分 (Quality Score, 满分 25)
  let qualityScore = 0;
  // 关键规则：不因 rating 缺失把地点误判为 0 分！
  if (poi.rating !== null && !isNaN(poi.rating)) {
    const rScore = (Math.max(0, Math.min(5, poi.rating)) / 5.0) * 20;
    qualityScore += rScore;
    reasons.push(`口碑评分 ${poi.rating.toFixed(1)}分 (+${rScore.toFixed(1)})`);
  } else {
    // 缺失评分时赋予中性 3.8 分
    qualityScore += 15.2;
    reasons.push('默认中性基准评分 (+15.2)');
  }

  if (poi.images && poi.images.length > 0) {
    qualityScore += 3;
  }
  if (poi.businessHours) {
    qualityScore += 2;
  }
  qualityScore = Math.min(25, qualityScore);

  // 3. 天气适配度分 (Weather Adaptation Score, 满分 20)
  let weatherScore = 15;
  const hasRain = weatherEvaluations.some((w) => w.indoorRecommended || w.tags.includes('rain'));
  const hasHighTemp = weatherEvaluations.some((w) => w.avoidMiddayOutdoor || w.tags.includes('high_temp'));
  const isIndoor = INDOOR_CATEGORIES.includes(poi.category) || (poi.tags || []).some((t) => t.includes('室内') || t.includes('展馆') || t.includes('商场'));

  if (hasRain) {
    if (isIndoor) {
      weatherScore = 20;
      reasons.push('雨天室内场馆优选 (+20)');
    } else {
      weatherScore = 8;
      reasons.push('雨天室外体感受限 (+8)');
    }
  } else if (hasHighTemp) {
    if (isIndoor) {
      weatherScore = 18;
      reasons.push('高温时段避暑优选 (+18)');
    } else {
      weatherScore = 12;
      reasons.push('高温户外需防晒 (+12)');
    }
  } else {
    weatherScore = 16;
  }

  // 4. 特定人群/地标级别加分 (Special Group Score, 满分 10)
  let specialGroupScore = 5;
  const fullText = `${poi.name} ${(poi.tags || []).join(' ')}`;
  if (fullText.includes('5A') || fullText.includes('国家级') || fullText.includes('世界遗产')) {
    specialGroupScore = 10;
    reasons.push('国家级核心景观/世界遗产 (+10)');
  } else if (fullText.includes('4A') || fullText.includes('知名') || fullText.includes('必打卡')) {
    specialGroupScore = 8;
    reasons.push('知名热门地标 (+8)');
  }

  // 5. 类别多样性分 (Diversity Score, 满分 10)
  let diversityScore = 8;
  if (poi.category === 'attraction' || poi.category === 'museum' || poi.category === 'food') {
    diversityScore = 10;
  }

  const totalScore = Number(
    (preferenceScore + qualityScore + weatherScore + specialGroupScore + diversityScore).toFixed(2)
  );

  return {
    poi,
    totalScore,
    scoreBreakdown: {
      preference: Number(preferenceScore.toFixed(2)),
      quality: Number(qualityScore.toFixed(2)),
      weather: Number(weatherScore.toFixed(2)),
      specialGroup: Number(specialGroupScore.toFixed(2)),
      diversity: Number(diversityScore.toFixed(2))
    },
    reasons
  };
}

export function rankAndSelectCandidates(
  pois: Poi[],
  options: CandidateScoreOptions = {}
): ScoredPoiCandidate[] {
  const maxCandidates = options.maxCandidates ?? 30;

  // 1. 对所有 POI 计算确定性分数
  const scoredList = pois.map((poi) => scorePoi(poi, options));

  // 2. 稳定排序：总分降序 -> 评分降序 -> providerPoiId 字典序 (tie-breaker)
  scoredList.sort((a, b) => {
    if (b.totalScore !== a.totalScore) {
      return b.totalScore - a.totalScore;
    }

    const ratingA = a.poi.rating ?? 3.8;
    const ratingB = b.poi.rating ?? 3.8;
    if (ratingB !== ratingA) {
      return ratingB - ratingA;
    }

    // 确定性 tie-breaker
    return (a.poi.providerPoiId || '').localeCompare(b.poi.providerPoiId || '');
  });

  // 3. 截断到受控数量
  return scoredList.slice(0, maxCandidates);
}

