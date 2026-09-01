import type { TripDay } from '@travel-miniapp/schemas';

export function formatDayTitle(day: TripDay): string {
  return `Day ${day.dayIndex} - ${day.date}`;
}

export function getItemTypeBadgeLabel(type: string): string {
  const map: Record<string, string> = {
    attraction: '景点',
    food: '美食',
    transport: '交通',
    accommodation: '住宿',
    rest: '休息'
  };
  return map[type] || type;
}

