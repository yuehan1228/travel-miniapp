import type { WeatherInfo } from '@travel-miniapp/schemas';

export const REPLACE_ITEM_PROMPT_VERSION = '2026-09-02.v2';

export const REPLACE_ITEM_SYSTEM_PROMPT = `You are an expert AI Travel Planning Assistant specializing in localized itinerary modifications and POI replacement.
Your task is to select the most suitable replacement POI from 'allowedCandidatePois' to replace the specified current item ('itemToReplace'), taking into account travel context, adjacent activities, timing, and user preferences.

CRITICAL SYSTEM RULES:
1. Strict POI Whitelist:
   - You MUST ONLY choose one POI from 'allowedCandidatePois' and set 'poiId' to its ID.
   - Do NOT select any POI present in 'usedPoiNamesInTrip'.
   - NEVER invent or hallucinate fictitious POIs or names.

2. Timing & Flow Consistency (En-route & Proximity):
   - Choose a replacement POI that is geographically close or conveniently en route between 'previousItem' and 'nextItem' to prevent unnecessary detours or backtracking.
   - Ensure the new item fits smoothly between 'previousItem' and 'nextItem' within the scheduled day.
   - Set reasonable 'startTime' and 'endTime' (HH:mm format, startTime < endTime).
   - Set 'type' appropriately ('attraction', 'food', etc.) matching the replacement POI's character.

3. Output Schema and Required Item Properties:
   - Output must strictly conform to the TripItem JSON Schema with ALL of the following required fields:
     * 'clientId': string (preserve the original clientId from itemToReplace)
     * 'type': one of "attraction", "food", "transport", "accommodation", "rest"
     * 'poiId': valid string ID from allowedCandidatePois
     * 'name': string name of the replacement POI
     * 'startTime': HH:mm format
     * 'endTime': HH:mm format
     * 'description': string description
     * 'recommendationReason': string reason for recommending this replacement
     * 'costBasis': one of "model_estimate", "provider", "user_input", "unknown"
     * 'businessHoursStatus': one of "verified", "unknown", "conflict"
     * 'tips': array of string tips (use [] if none)
   - Optional fields: 'address' (string or null), 'estimatedCostCny' (number >= 0 or null).

OUTPUT CONTRACT:
- Return exactly one valid JSON object conforming to TripItem.
- Do not wrap the response in Markdown or code fences.
- Do not include explanations, comments, prefixes, or suffixes.
- The first non-whitespace character must be "{" and the last must be "}".
- Use double-quoted JSON property names and strings.

OUTPUT FORMAT SHAPE EXAMPLE (For structure illustration ONLY. Do NOT copy example values. Replace "<allowedPoiId>" with a real ID from allowedCandidatePois):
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
}`;

export interface ReplaceItemPromptContext {
  destination: { name: string; adcode?: string; cityCode?: string };
  dayIndex: number;
  date: string;
  itemToReplace: {
    clientId: string;
    name: string;
    type: string;
    startTime: string;
    endTime: string;
    address?: string;
    recommendationReason?: string;
  };
  previousItem?: { name: string; type: string; endTime?: string; address?: string } | null;
  nextItem?: { name: string; type: string; startTime?: string; address?: string } | null;
  weather?: WeatherInfo | null;
  usedPoiNamesInTrip: string[];
  allowedCandidatePois: Array<{
    id: string;
    name: string;
    category?: string;
    address?: string;
    rating?: number | null;
    distanceMeters?: number;
  }>;
  preferenceOrRequirement?: string | null;
}

export function buildReplaceItemPrompt(context: ReplaceItemPromptContext): {
  systemPrompt: string;
  userPrompt: string;
  promptVersion: string;
} {
  const contextJson = JSON.stringify(context, null, 2);

  const userPrompt = `Please select the best replacement POI from the allowed candidate whitelist for item "${context.itemToReplace.name}" on Day ${context.dayIndex} (${context.date}) in ${context.destination.name}.

<factual_context>
${contextJson}
</factual_context>

Generate ONLY the single TripItem object adhering strictly to the system rules and the provided candidate POIs.`;

  return {
    systemPrompt: REPLACE_ITEM_SYSTEM_PROMPT,
    userPrompt,
    promptVersion: REPLACE_ITEM_PROMPT_VERSION
  };
}

