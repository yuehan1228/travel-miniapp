import type { WeatherInfo } from '@travel-miniapp/schemas';

export type WeatherConstraintTag = 'rain' | 'high_temp' | 'low_temp' | 'strong_wind' | 'bad_air';

export interface WeatherRulesConfig {
  highTempThresholdC: number;
  lowTempThresholdC: number;
  strongWindScaleMin: number;
  rainKeywords: string[];
  poorAirKeywords: string[];
}

export const DEFAULT_WEATHER_RULES_CONFIG: WeatherRulesConfig = {
  highTempThresholdC: 35,
  lowTempThresholdC: 0,
  strongWindScaleMin: 5,
  rainKeywords: ['雨', '暴雨', '大雨', '中雨', '阵雨', '雷阵雨', '雪', '暴雪', '大雪', '雨夹雪'],
  poorAirKeywords: ['中度污染', '重度污染', '严重污染']
};

export interface WeatherConstraintEvaluation {
  date: string;
  indoorRecommended: boolean;
  avoidMiddayOutdoor: boolean;
  tags: WeatherConstraintTag[];
  advice: string[];
  promptGuidance: string | null;
}

function parseWindScale(windScale: string | null): number {
  if (!windScale) return 0;
  const match = windScale.match(/(\d+)/);
  return match ? parseInt(match[1], 10) : 0;
}

export function evaluateWeatherConstraints(
  weather: WeatherInfo,
  customConfig?: Partial<WeatherRulesConfig>
): WeatherConstraintEvaluation {
  const config: WeatherRulesConfig = {
    ...DEFAULT_WEATHER_RULES_CONFIG,
    ...customConfig
  };

  const tags: WeatherConstraintTag[] = [];
  const advice: string[] = [];
  let indoorRecommended = false;
  let avoidMiddayOutdoor = false;

  if (weather.weatherType === 'unavailable') {
    return {
      date: weather.date,
      indoorRecommended: false,
      avoidMiddayOutdoor: false,
      tags: [],
      advice: ['天气数据暂不可用，请根据出行季节自备常规衣物与雨具。'],
      promptGuidance: null
    };
  }

  // 1. 雨雪降水判定
  const hasRainKeyword = config.rainKeywords.some((kw) => weather.condition.includes(kw));
  const hasPrecipitation = (weather.precipitationMm ?? 0) > 0;

  if (hasRainKeyword || hasPrecipitation) {
    tags.push('rain');
    indoorRecommended = true;
    advice.push('有降雨或降雪天气，建议减少长距离户外及登山徒步，优先安排室内展馆或商业街区。');
  }

  // 2. 高温判定 (>= 35℃)
  if (weather.tempMaxC != null && weather.tempMaxC >= config.highTempThresholdC) {
    tags.push('high_temp');
    avoidMiddayOutdoor = true;
    advice.push(`预计最高气温达到 ${weather.tempMaxC}℃，建议 11:30~15:00 避免长时间户外暴晒，增加室内或午休时间。`);
  }

  // 3. 低温判定 (<= 0℃)
  if (weather.tempMinC != null && weather.tempMinC <= config.lowTempThresholdC) {
    tags.push('low_temp');
    advice.push(`预计最低气温 ${weather.tempMinC}℃，天气寒冷，请做好防寒保暖，减少夜间长时间户外逗留。`);
  }

  // 4. 大风判定 (>= 5级)
  const windLevel = parseWindScale(weather.windScale ?? null);
  if (windLevel >= config.strongWindScaleMin) {
    tags.push('strong_wind');
    advice.push(`风力较大（${weather.windScale}），户外体感温度偏低，水上或高空项目需注意安全。`);
  }

  // 5. 空气质量判定
  if (weather.airQuality && config.poorAirKeywords.some((kw) => weather.airQuality!.includes(kw))) {
    tags.push('bad_air');
    indoorRecommended = true;
    advice.push(`空气质量为 ${weather.airQuality}，敏感人群建议佩戴防护口罩并优先室内活动。`);
  }

  // 生成供 LLM Prompt 使用的精简约束说明
  let promptGuidance: string | null = null;
  if (tags.length > 0) {
    const guidanceParts: string[] = [];
    if (indoorRecommended) guidanceParts.push('优先安排室内景点，避免长时间户外');
    if (avoidMiddayOutdoor) guidanceParts.push('正午高温时段(11:30-15:00)安排室内餐饮或休息');
    promptGuidance = `[${weather.date} 天气约束: ${weather.condition}, ${guidanceParts.join('; ')}]`;
  }

  return {
    date: weather.date,
    indoorRecommended,
    avoidMiddayOutdoor,
    tags,
    advice,
    promptGuidance
  };
}

