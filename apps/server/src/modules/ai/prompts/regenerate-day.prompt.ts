import type { WeatherInfo } from '@travel-miniapp/schemas';

export const REGENERATE_DAY_PROMPT_VERSION = '2026-09-02.v2';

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

3. Geographic Proximity & Sequential Routing (Avoid Backtracking):
   - Organize activities and dining in logical spatial sequence from the morning start point (or 'previousDayBoundary') to the evening end point (or 'nextDayBoundary').
   - Pick candidate POIs in the same district/neighborhood to eliminate unnecessary crisscrossing or long detour transit across the city.

4. Weather Adaptation:
   - Check 'weather' for the target date. On rainy or extreme temperature days, prioritize indoor venues and reduce outdoor walking.

4. Output Schema and Required Item Properties:
   - Output must strictly conform to the TripDay JSON Schema (with dayIndex, date, weatherDate, summary, items).
   - Every object in 'items' MUST include ALL of the following required fields:
     * 'clientId': string identifier (e.g. "item-d1-1", "item-d1-2")
     * 'type': one of "attraction", "food", "transport", "accommodation", "rest"
     * 'poiId': valid string ID from allowedCandidatePois or null
     * 'name': string name of the venue or activity
     * 'startTime': time in HH:mm format
     * 'endTime': time in HH:mm format
     * 'description': string description of the activity
     * 'recommendationReason': string explanation for recommending this item
     * 'costBasis': one of "model_estimate", "provider", "user_input", "unknown"
     * 'businessHoursStatus': one of "verified", "unknown", "conflict"
     * 'tips': array of string tips (use [] if none)
   - Optional item fields: 'address' (string or null), 'estimatedCostCny' (number >= 0 or null).

OUTPUT CONTRACT:
- Return exactly one valid JSON object conforming to TripDay.
- Do not wrap the response in Markdown or code fences.
- Do not include explanations, comments, prefixes, or suffixes.
- The first non-whitespace character must be "{" and the last must be "}".
- Use double-quoted JSON property names and strings.

OUTPUT FORMAT SHAPE EXAMPLE (For structure illustration ONLY. Do NOT copy example values. Replace "<allowedPoiId>" with a real ID from allowedCandidatePois):
{
  "dayIndex": 1,
  "date": "2026-09-01",
  "weatherDate": "2026-09-01",
  "summary": "第1天行程概览",
  "items": [
    {
      "clientId": "item-d1-1",
      "type": "attraction",
      "poiId": "<allowedPoiId>",
      "name": "景点名称",
      "startTime": "09:30",
      "endTime": "11:30",
      "description": "游览说明",
      "recommendationReason": "推荐理由",
      "costBasis": "model_estimate",
      "businessHoursStatus": "verified",
      "tips": []
    }
  ]
}`;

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
