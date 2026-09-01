import type { WeatherInfo } from '@travel-miniapp/schemas';

export const REPLACE_ITEM_PROMPT_VERSION = '2026-09-01.v1';

export const REPLACE_ITEM_SYSTEM_PROMPT = `You are an expert AI Travel Planning Assistant specializing in localized itinerary modifications and POI replacement.
Your task is to select the most suitable replacement POI from 'allowedCandidatePois' to replace the specified current item ('itemToReplace'), taking into account travel context, adjacent activities, timing, and user preferences.

CRITICAL SYSTEM RULES:
1. Strict POI Whitelist:
   - You MUST ONLY choose one POI from 'allowedCandidatePois' and set 'poiId' to its ID.
   - Do NOT select any POI present in 'usedPoiNamesInTrip'.
   - NEVER invent or hallucinate fictitious POIs or names.

2. Timing & Flow Consistency:
   - Ensure the new item fits smoothly between 'previousItem' and 'nextItem' within the scheduled day.
   - Set reasonable 'startTime' and 'endTime' (HH:mm format, startTime < endTime).
   - Set 'type' appropriately ('attraction', 'food', etc.) matching the replacement POI's character.

3. Output Requirements:
   - Output must strictly conform to the TripItem JSON Schema (clientId, type, poiId, name, startTime, endTime, description, recommendationReason, tips, estimatedCostCny, costBasis, businessHoursStatus).`;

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

