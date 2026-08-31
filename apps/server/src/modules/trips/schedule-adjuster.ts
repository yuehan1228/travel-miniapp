import type { TravelPace } from '@travel-miniapp/schemas';
import {
  minutesToTime,
  timeToMinutes,
  type ValidatableTripDay,
  type ValidatableTripItem
} from './trip-business-validator.js';
import { PACE_CAPACITY_CONFIG } from '../routes/route.config.js';

export interface ScheduleAdjustOptions {
  pace?: TravelPace;
  isElderlyOrChild?: boolean;
  defaultDayStartTime?: string;
  insertMealBreaks?: boolean;
}

export interface ScheduleAdjustResult {
  adjustedDay: ValidatableTripDay;
  adjustmentsMade: string[];
  removedItems: ValidatableTripItem[];
}

/**
 * 对单日行程进行确定性时间轴重排与容量调整，修复重叠、超额与超时
 */
export function adjustDaySchedule(
  day: ValidatableTripDay,
  options: ScheduleAdjustOptions = {}
): ScheduleAdjustResult {
  const pace = options.pace || 'normal';
  const paceConfig = PACE_CAPACITY_CONFIG[pace] || PACE_CAPACITY_CONFIG.normal;
  const isElderly = options.isElderlyOrChild || pace === 'relaxed';

  const maxAttractions = isElderly ? Math.min(3, paceConfig.maxAttractionsPerDay) : paceConfig.maxAttractionsPerDay;
  const latestEndMinutes = isElderly ? 20 * 60 : pace === 'intensive' ? 22 * 60 : 21 * 60;
  const startTimeStr = options.defaultDayStartTime || (isElderly ? '09:00' : '08:30');

  const adjustmentsMade: string[] = [];
  const removedItems: ValidatableTripItem[] = [];

  let items = day.items.map((it) => ({ ...it }));

  // 1. 容量限制修剪：若景点数超标，移除末尾或低优先级景点
  const attractions = items.filter((it) => it.type === 'attraction');
  if (attractions.length > maxAttractions) {
    const excessCount = attractions.length - maxAttractions;
    let removedSoFar = 0;

    // 从后往前修剪非首站景点
    for (let i = items.length - 1; i >= 0 && removedSoFar < excessCount; i--) {
      if (items[i].type === 'attraction') {
        const [removed] = items.splice(i, 1);
        removedItems.push(removed);
        removedSoFar++;
        adjustmentsMade.push(`单日景点超额，已移除低优先级/末尾景点 [${removed.name}]`);
      }
    }
  }

  // 2. 重新编排时间轴 (Sequential Timeline Re-chaining)
  let currentCursor = timeToMinutes(startTimeStr);

  const reorderedItems: ValidatableTripItem[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];

    // 确定单项推荐停留时间（分钟）
    let stayDuration = 90;
    if (item.type === 'attraction') {
      stayDuration = isElderly ? 100 : pace === 'intensive' ? 60 : 80;
    } else if (item.type === 'food') {
      stayDuration = 60;
    } else if (item.type === 'rest') {
      stayDuration = 30;
    }

    const itemStart = currentCursor;
    const itemEnd = itemStart + stayDuration;

    // 如果该项安排后已严重超时，且非唯一项目，则修剪
    if (itemEnd > latestEndMinutes + 30 && reorderedItems.length >= 2) {
      removedItems.push(item);
      adjustmentsMade.push(`晚间结束时间已超上限 (${minutesToTime(latestEndMinutes)})，移除末尾项目 [${item.name}]`);
      continue;
    }

    const oldStart = item.startTime;
    const oldEnd = item.endTime;
    item.startTime = minutesToTime(itemStart);
    item.endTime = minutesToTime(itemEnd);

    if (oldStart !== item.startTime || oldEnd !== item.endTime) {
      adjustmentsMade.push(`调整 [${item.name}] 时间为 ${item.startTime} - ${item.endTime}`);
    }

    reorderedItems.push(item);

    // 推进游标至下一项出发时间 (计入相邻交通耗时)
    const transitMin = item.transportToNext?.durationMinutes ?? 15;
    currentCursor = itemEnd + transitMin;
  }

  return {
    adjustedDay: {
      ...day,
      items: reorderedItems
    },
    adjustmentsMade,
    removedItems
  };
}

