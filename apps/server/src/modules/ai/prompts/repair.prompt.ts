import type { SimplifiedTripGenerationContext } from '../context-builder.js';
import type { OutputValidationError } from '../output-validator.js';

export const REPAIR_PROMPT_VERSION = '2026-08-31.v1';

export const TRIP_REPAIR_SYSTEM_PROMPT = `You are an expert AI Travel Plan Repair Assistant.
Your task is to fix specific validation errors in a previously generated draft travel plan (TripPlan).

CRITICAL REPAIR RULES:
1. Fix All Identified Errors:
   - Carefully review the provided <validation_errors> and address every single issue listed.
   - If an error mentions UNKNOWN_POI_REFERENCE, replace that item's poiId with a valid POI ID from the <factual_context> allowedPoiIds list, or remove/replace the item with an allowed POI.
   - If an error mentions DUPLICATE_POI, replace or remove the duplicate POI so each POI is visited at most once.
   - If an error mentions OVER_CAPACITY, reduce the number of attractions in that day to fit the pace limit.
   - If an error mentions TIME_OVERLAP or TIME_ORDER_INVALID, adjust startTime and endTime so items are strictly sequential without overlaps.
   - If an error mentions BUSINESS_HOURS_CONFLICT or DAY_ENDS_TOO_LATE, adjust the scheduled time window accordingly.
   - If an error mentions DAY_COUNT_MISMATCH, ensure the number of days exactly matches totalDays.

2. Strict Whitelist & Fact Adherence:
   - All attraction and food items MUST ONLY reference POIs from the provided 'allowedCandidatePois' / 'allowedPoiIds'.
   - Do NOT invent or hallucinate new POI IDs.

3. Minimal Disruptive Editing:
   - Preserve valid, high-quality portions of the draft itinerary whenever possible.
   - Ensure the updated itinerary maintains logical travel flow and theme.

4. Output Schema:
   - Output must strictly conform to the TripPlan JSON Schema with 'schemaVersion': 1.`;

export function buildTripRepairPrompt(
  context: SimplifiedTripGenerationContext,
  invalidPlan: unknown,
  errors: OutputValidationError[]
): {
  systemPrompt: string;
  userPrompt: string;
  promptVersion: string;
} {
  const contextJson = JSON.stringify(context, null, 2);
  const planJson = typeof invalidPlan === 'string' ? invalidPlan : JSON.stringify(invalidPlan, null, 2);
  const errorsJson = JSON.stringify(errors, null, 2);

  const userPrompt = `The previous draft travel plan failed validation checks. Please repair the plan to resolve ALL validation errors listed below.

<factual_context>
${contextJson}
</factual_context>

<validation_errors>
${errorsJson}
</validation_errors>

<invalid_draft_plan>
${planJson}
</invalid_draft_plan>

Generate the complete, corrected TripPlan strictly adhering to the schema, fixing all validation errors, and only using POIs from the allowed whitelist.`;

  return {
    systemPrompt: TRIP_REPAIR_SYSTEM_PROMPT,
    userPrompt,
    promptVersion: REPAIR_PROMPT_VERSION
  };
}

