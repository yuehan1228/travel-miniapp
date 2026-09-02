import { Text, View } from '@tarojs/components';
import type { WeatherInfo, WeatherType } from '@travel-miniapp/schemas';
import './index.scss';

export interface WeatherCardProps {
  weather: WeatherInfo;
  showDate?: boolean;
}

const WEATHER_TYPE_CONFIG: Record<WeatherType, { label: string; cls: string }> = {
  forecast: { label: '实时预报', cls: 'weather-tag--forecast' },
  climate_reference: { label: '常年气候参考（非预报）', cls: 'weather-tag--climate' },
  unavailable: { label: '天气暂不可用', cls: 'weather-tag--unavailable' }
};

export function WeatherCard({ weather, showDate = false }: WeatherCardProps) {
  const typeConfig = WEATHER_TYPE_CONFIG[weather.weatherType] || {
    label: weather.weatherType,
    cls: ''
  };

  const hasTemp = weather.tempMinC !== null || weather.tempMaxC !== null;

  return (
    <View className={`weather-card weather-card--${weather.weatherType}`}>
      {/* Header: Date + Weather Type Badge */}
      <View className="weather-card__header">
        <View className="weather-card__title-left">
          {showDate && <Text className="weather-card__date">{weather.date}</Text>}
          <Text className="weather-card__condition">{weather.condition || '天气良好'}</Text>
        </View>

        <View className={`weather-tag ${typeConfig.cls}`}>
          <Text className="weather-tag__text">{typeConfig.label}</Text>
        </View>
      </View>

      {/* Main Temperature & Indicators */}
      {weather.weatherType !== 'unavailable' ? (
        <View className="weather-card__body">
          {hasTemp && (
            <View className="temp-display">
              <Text className="temp-display__val">
                {weather.tempMinC !== null ? `${weather.tempMinC}°` : ''}
                {weather.tempMinC !== null && weather.tempMaxC !== null ? ' ~ ' : ''}
                {weather.tempMaxC !== null ? `${weather.tempMaxC}°C` : ''}
              </Text>
            </View>
          )}

          <View className="weather-metrics-grid">
            {weather.precipitationMm !== null && weather.precipitationMm !== undefined && (
              <View className="metric-item">
                <Text className="metric-item__label">降水</Text>
                <Text className="metric-item__val">{weather.precipitationMm}mm</Text>
              </View>
            )}
            {weather.windScale && (
              <View className="metric-item">
                <Text className="metric-item__label">风力</Text>
                <Text className="metric-item__val">{weather.windScale}</Text>
              </View>
            )}
            {weather.airQuality && (
              <View className="metric-item">
                <Text className="metric-item__label">空气质量</Text>
                <Text className="metric-item__val">{weather.airQuality}</Text>
              </View>
            )}
          </View>
        </View>
      ) : (
        <View className="weather-unavailable-box">
          <Text className="weather-unavailable-text">
            {weather.confidenceNote || '暂无实时天气预报，请临近出行前关注最新天气'}
          </Text>
        </View>
      )}

      {/* Climate Reference Notice */}
      {weather.weatherType === 'climate_reference' && (
        <View className="climate-notice-box">
          <Text className="climate-notice-text">
            💡 此数据基于目的地历史同期常年气候统计，非即时天气预报，仅供行程准备参考
          </Text>
        </View>
      )}

      {/* Confidence / Source Footnote */}
      <View className="weather-card__footer">
        <Text className="weather-source">
          数据来源：{weather.sourceName || '和风天气'}
          {weather.sourceUpdatedAt ? ` · 更新于 ${weather.sourceUpdatedAt.slice(0, 10)}` : ''}
        </Text>
        {weather.confidenceNote && (
          <Text className="weather-confidence-note">{weather.confidenceNote}</Text>
        )}
      </View>
    </View>
  );
}

