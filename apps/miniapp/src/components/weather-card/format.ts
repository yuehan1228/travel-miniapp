import type { WeatherInfo, WeatherType } from '@travel-miniapp/schemas';

export const WEATHER_TYPE_CONFIG: Record<WeatherType, { label: string; cls: string }> = {
  forecast: { label: '实时预报', cls: 'weather-tag--forecast' },
  climate_reference: { label: '常年气候参考（非预报）', cls: 'weather-tag--climate' },
  unavailable: { label: '天气暂不可用', cls: 'weather-tag--unavailable' }
};

export function formatTemperatureRange(min: number | null, max: number | null): string {
  if (min === null && max === null) return '暂无温度数据';
  if (min !== null && max !== null) return `${min}° ~ ${max}°C`;
  if (min !== null) return `${min}°C`;
  return `${max}°C`;
}

