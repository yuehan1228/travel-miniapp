import type { Poi, UserPreference } from '@travel-miniapp/schemas';

export interface DietaryRestrictions {
  noSpicy?: boolean;
  halal?: boolean;
  vegetarian?: boolean;
  noSeafood?: boolean;
  lightMeal?: boolean;
}

export interface FoodCandidateOptions {
  dietary?: DietaryRestrictions;
  preferences?: UserPreference[];
  targetAreaName?: string;
  maxCandidates?: number;
}

export interface FoodCandidateResult {
  hasNamedCandidates: boolean;
  candidates: {
    poi: Poi;
    matchScore: number;
    reasons: string[];
    suggestedCuisine?: string;
  }[];
  fallbackSuggestion?: {
    areaName: string;
    description: string;
    tips: string[];
  };
}

export function filterAndScoreFoodCandidates(
  pois: Poi[],
  options: FoodCandidateOptions = {}
): FoodCandidateResult {
  const dietary = options.dietary ?? {};
  const maxCandidates = options.maxCandidates ?? 10;

  const foodPois = pois.filter((p) => p.category === 'food');

  const scored = foodPois.map((p) => {
    let score = (p.rating ?? 4.0) * 10;
    const reasons: string[] = [];
    const text = `${p.name} ${(p.tags || []).join(' ')} ${p.description || ''}`;

    if (dietary.noSpicy && (text.includes('川菜') || text.includes('湘菜') || text.includes('麻辣') || text.includes('火锅'))) {
      score -= 30;
      reasons.push('可能包含辛辣食物');
    }
    if (dietary.halal) {
      if (text.includes('清真') || text.includes('穆斯林')) {
        score += 30;
        reasons.push('清真餐厅');
      } else {
        score -= 20;
      }
    }
    if (dietary.vegetarian) {
      if (text.includes('素食') || text.includes('轻食') || text.includes('蔬食')) {
        score += 30;
        reasons.push('素食友好');
      }
    }
    if (dietary.noSeafood && (text.includes('海鲜') || text.includes('刺身') || text.includes('烤鱼'))) {
      score -= 30;
      reasons.push('可能包含海鲜');
    }

    if (options.preferences?.includes('food')) {
      score += 15;
      reasons.push('契合美食偏好');
    }

    return {
      poi: p,
      matchScore: Math.max(0, score),
      reasons
    };
  });

  scored.sort((a, b) => b.matchScore - a.matchScore);
  const topCandidates = scored.filter((s) => s.matchScore > 20).slice(0, maxCandidates);

  if (topCandidates.length > 0) {
    return {
      hasNamedCandidates: true,
      candidates: topCandidates
    };
  }

  const area = options.targetAreaName || '目的地中心商圈';
  return {
    hasNamedCandidates: false,
    candidates: [],
    fallbackSuggestion: {
      areaName: area,
      description: `建议前往${area}及周边美食街区自由就餐，品尝当地特色小吃与知名餐饮`,
      tips: ['现场根据个人口味及排队情况灵活选择', '建议就近选择干净卫生的品牌连锁或特色餐馆']
    }
  };
}

