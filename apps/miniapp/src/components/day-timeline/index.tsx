import { Text, View } from '@tarojs/components';
import type { TripDay, TripItem, WeatherInfo } from '@travel-miniapp/schemas';
import { TripItemCard } from '../trip-item-card/index.tsx';
import { WeatherCard } from '../weather-card/index.tsx';
import './index.scss';

export interface DayTimelineProps {
  day: TripDay;
  weather?: WeatherInfo;
  onItemClick?: (item: TripItem) => void;
  onReplaceItem?: (item: TripItem) => void;
}

export function DayTimeline({ day, weather, onItemClick, onReplaceItem }: DayTimelineProps) {
  const items = day.items || [];

  return (
    <View className="day-timeline">
      {/* Day summary & weather header */}
      <View className="day-header-card">
        <View className="day-title-row">
          <View className="day-index-badge">
            <Text className="day-index-badge__text">Day {day.dayIndex}</Text>
          </View>
          <Text className="day-date-text">{day.date}</Text>
        </View>

        {day.summary && (
          <Text className="day-summary-text">{day.summary}</Text>
        )}

        {/* Modular Weather Card */}
        {weather && <WeatherCard weather={weather} />}
      </View>

      {/* Timeline items list */}
      <View className="timeline-items-container">
        {items.length === 0 ? (
          <View className="empty-day-state">
            <Text className="empty-day-text">今日暂无具体行程安排</Text>
          </View>
        ) : (
          items.map((item, idx) => (
            <TripItemCard
              key={item.clientId || `${day.dayIndex}-${idx}`}
              item={item}
              isLast={idx === items.length - 1}
              onItemClick={onItemClick}
              onReplaceClick={onReplaceItem}
            />
          ))
        )}
      </View>
    </View>
  );
}
