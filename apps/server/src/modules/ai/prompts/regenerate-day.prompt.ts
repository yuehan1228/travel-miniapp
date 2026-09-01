import type { TripDay, WeatherInfo } from '@travel-miniapp/schemas';

export const REGENERATE_DAY_PROMPT_VERSION = '2026-09-01.v1';

export const REGENERATE_DAY_SYSTEM_PROMPT = `You are an expert AI Travel Planning Assistant specializing in single-day itinerary optimization and regeneration.
Your task is to re-plan ONLY the specified target day (TripDay) while maintaining continuity with adjacent days and strictly respecting factual constraints.

CRITICAL SYSTEM RULES:
1. Strict POI Whitelist & Deduplication:
   - For all 'attraction' and 'food' items, you MUST ONLY choose POIs from 'allowedCandidatePois' and set 'poiId' to the corresponding ID.
   - Do NOT reuse POIs listed in 'usedPoiNamesInOtherDays'.
   - NEVER hallucinate fictitious attraction names or restaurant names.

2. Boundary Continuity & Time Management:
   - Check 'previousDayBoundary' (the ending activity or accommodation of the prior day) and 'nextDayBoundary' (the starting activity of the next day) to ensure smooth travel flow.
   - Schedule non-overlapping items in chronological order (startTime < endTime, format HH:mm).
   - Ensure the day starts around 08:30-09:30 and ends by 20:00-21:30.
   - Adhere to the travel pace:
     * relaxed: 2-3 attractions/activities.
     * normal: 3-4 attractions/activities.
     * intensive: 4-5 attractions/activities.

3. Weather Adaptation:
   - Check 'weather' for the target date. On rainy or extreme temperature days, prioritize indoor venues and reduce outdoor walking.

4. Output Schema:
   - Output must strictly conform to the TripDay JSON Schema (with dayIndex, date, weatherDate, summary, items).`;

export interface RegenerateDayPromptContext {
  destination: { name: string; adcode: string; cityCode: string };
  dayIndex: number;
  date: string;
  pace: string;
  transportPreference: string;
  peopleCount: number;
  weather?: WeatherInfo | null;
  previousDayBoundary?: { name: string; type: string; endTime?: string; address?: string } | null;
  nextDayBoundary?: { name: string; type: string; startTime?: string; address?: string } | null;
  usedPoiNamesInOtherDays: string[];
  allowedCandidatePois: Array<{
    id: string;
    name: string;
    category?: string;
    address?: string;
    rating?: number | null;
  }>;
  additionalRequirements?: string | null;
}

export function buildRegenerateDayPrompt(context: RegenerateDayPromptContext): {
  systemPrompt: string;
  userPrompt: string;
  promptVersion: string;
} {
  const contextJson = JSON.stringify(context, null, 2);

  const userPrompt = `Please regenerate the schedule for Day ${context.dayIndex} (${context.date}) in ${context.destination.name} based on the following verified factual context and constraints:

<factual_context>
${contextJson}
</factual_context>

Generate ONLY the single TripDay object adhering strictly to the system rules and the provided candidate POIs.`;

  return {
    systemPrompt: REGENERATE_DAY_SYSTEM_PROMPT,
    userPrompt,
    promptVersion: REGENERATE_DAY_PROMPT_VERSION
  };
}
